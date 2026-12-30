/* tools.chuantu.de 多语言切换：按需加载语言包 JSON，按最长词匹配翻译页面文本，并跟随动态渲染内容。 */
(function () {
  'use strict';

  var REG = [
    { code: 'zh', label: '简体中文', html: 'zh-CN', hreflang: 'zh-CN' },
    { code: 'zh-Hant', label: '繁體中文', html: 'zh-Hant', hreflang: 'zh-Hant' },
    { code: 'en', label: 'English', html: 'en', hreflang: 'en' },
    { code: 'ja', label: '日本語', html: 'ja', hreflang: 'ja' },
    { code: 'ko', label: '한국어', html: 'ko', hreflang: 'ko' },
    { code: 'fr', label: 'Français', html: 'fr', hreflang: 'fr' },
    { code: 'de', label: 'Deutsch', html: 'de', hreflang: 'de' },
    { code: 'it', label: 'Italiano', html: 'it', hreflang: 'it' },
    { code: 'pt', label: 'Português', html: 'pt', hreflang: 'pt' },
    { code: 'ru', label: 'Русский', html: 'ru', hreflang: 'ru' },
    { code: 'tr', label: 'Türkçe', html: 'tr', hreflang: 'tr' },
    { code: 'hi', label: 'हिन्दी', html: 'hi', hreflang: 'hi' }
  ];
  var BY_CODE = {};
  REG.forEach(function (r) { BY_CODE[r.code] = r; });

  function normalizeLang(raw) {
    if (!raw) return '';
    var v = String(raw).trim();
    if (BY_CODE[v]) return v;
    var low = v.toLowerCase();
    for (var i = 0; i < REG.length; i++) {
      if (REG[i].code.toLowerCase() === low) return REG[i].code;
    }
    if (low === 'zh-cn' || low === 'zh-hans' || low === 'zh' || low === 'zh-sg') return 'zh';
    if (low === 'zh-tw' || low === 'zh-hk' || low === 'zh-mo' || low === 'zh-hant') return 'zh-Hant';
    var primary = low.split('-')[0];
    for (var j = 0; j < REG.length; j++) {
      if (REG[j].code.toLowerCase().split('-')[0] === primary && primary !== 'zh') return REG[j].code;
    }
    return '';
  }

  function readCookie(name) {
    var parts = document.cookie ? document.cookie.split('; ') : [];
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      var eq = p.indexOf('=');
      if (eq > 0 && p.slice(0, eq) === name) return decodeURIComponent(p.slice(eq + 1));
    }
    return '';
  }

  function setCookie(lang) {
    var secure = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = 'lang=' + encodeURIComponent(lang) + '; path=/; max-age=31536000; SameSite=Lax' + secure;
  }

  var params = new URLSearchParams(location.search);
  var queryLang = normalizeLang(params.get('lang'));
  var cookieLang = normalizeLang(readCookie('lang'));
  var lang = queryLang || cookieLang || 'zh';
  if (queryLang) setCookie(queryLang);

  var state = { lang: lang, dict: null, trie: null, templates: [], tplByFirst: {}, tplAny: [] };

  function switchUrl(code) {
    var u = new URL(location.href);
    u.searchParams.set('lang', code);
    return u.pathname + u.search + u.hash;
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function syncSwitcher() {
    var cur = BY_CODE[lang] || BY_CODE.zh;
    document.documentElement.lang = cur.html;

    var drops = document.querySelectorAll('.nav-lang-drop');
    for (var i = 0; i < drops.length; i++) {
      var label = drops[i].querySelector('.nav-lang-label');
      if (label) label.textContent = cur.label;
      var menu = drops[i].querySelector('.lang-menu');
      if (menu) {
        menu.innerHTML = REG.map(function (r) {
          if (r.code === lang) return '<li><span class="lang-on" aria-current="true">' + esc(r.label) + '</span></li>';
          return '<li><a href="' + esc(switchUrl(r.code)) + '" hreflang="' + r.hreflang + '" lang="' + r.html + '" rel="alternate">' + esc(r.label) + '</a></li>';
        }).join('');
      }
    }

    var footers = document.querySelectorAll('.ft-lang');
    for (var j = 0; j < footers.length; j++) {
      footers[j].innerHTML = [BY_CODE.zh, BY_CODE.en].map(function (r) {
        if (r.code === lang) return '<span class="ft-lang-on" aria-current="true" lang="' + r.html + '">' + esc(r.label) + '</span>';
        return '<a href="' + esc(switchUrl(r.code)) + '" hreflang="' + r.hreflang + '" lang="' + r.html + '" rel="alternate">' + esc(r.label) + '</a>';
      }).join('');
    }
  }

  function buildTrie(dict) {
    var root = Object.create(null);
    for (var key in dict) {
      if (!Object.prototype.hasOwnProperty.call(dict, key) || !key) continue;
      var node = root;
      for (var i = 0; i < key.length; i++) {
        var ch = key[i];
        if (!node[ch]) node[ch] = Object.create(null);
        node = node[ch];
      }
      node['$'] = dict[key];
    }
    return root;
  }

  function escapeRe(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function buildTemplates(dict) {
    var tpls = [];
    var byFirst = Object.create(null);
    var any = [];
    for (var key in dict) {
      if (!Object.prototype.hasOwnProperty.call(dict, key) || key.indexOf('%s') < 0) continue;
      var parts = key.split('%s').map(escapeRe);
      var rep = dict[key];
      var tpl = { re: new RegExp('^' + parts.join('(.+?)') + '$'), rep: rep };
      tpls.push(tpl);
      var lead = key.split('%s')[0].trim();
      if (lead.length >= 2) {
        var first = lead[0];
        if (!byFirst[first]) byFirst[first] = [];
        byFirst[first].push(tpl);
      } else {
        any.push(tpl);
      }
    }
    state.templates = tpls;
    state.tplByFirst = byFirst;
    state.tplAny = any;
  }

  function translateTemplate(str) {
    if (!state.templates.length) return null;
    var trimmed = str.trim();
    if (!trimmed) return null;
    var list = state.tplAny;
    var group = state.tplByFirst[trimmed[0]];
    if (group) list = group.concat(list);
    for (var i = 0; i < list.length; i++) {
      var m = list[i].re.exec(trimmed);
      if (!m) continue;
      var idx = 1;
      var out = list[i].rep.replace(/%s/g, function () { return idx < m.length ? m[idx++] : '%s'; });
      return str.replace(trimmed, out);
    }
    return null;
  }

  function translateString(str) {
    if (!str || !state.trie) return str;
    var tplOut = translateTemplate(str);
    if (tplOut !== null) return tplOut;
    var root = state.trie;
    var out = '';
    var i = 0;
    var n = str.length;
    while (i < n) {
      var node = root;
      var j = i;
      var bestEnd = -1;
      var bestRep = '';
      while (j < n) {
        var next = node[str[j]];
        if (!next) break;
        node = next;
        j++;
        if (Object.prototype.hasOwnProperty.call(node, '$')) {
          bestEnd = j;
          bestRep = node['$'];
        }
      }
      if (bestEnd > i) {
        out += bestRep;
        i = bestEnd;
      } else {
        out += str[i];
        i++;
      }
    }
    return out;
  }

  function skipNode(el) {
    if (!el || !el.closest) return false;
    return !!el.closest('script,style,noscript,textarea,code,pre,[data-no-i18n],.notranslate');
  }

  function translateTextNode(node) {
    if (!node || node.nodeType !== 3 || !state.trie) return;
    var parent = node.parentElement;
    if (skipNode(parent)) return;
    var v = node.nodeValue;
    if (!v || !v.trim()) return;
    var nv = translateString(v);
    if (nv !== v) node.nodeValue = nv;
  }

  var ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];
  function translateElementAttributes(el) {
    if (!el || el.nodeType !== 1 || !state.trie || skipNode(el)) return;
    for (var i = 0; i < ATTRS.length; i++) {
      var a = ATTRS[i];
      if (el.hasAttribute && el.hasAttribute(a)) {
        var v = el.getAttribute(a);
        var nv = translateString(v);
        if (nv !== v) el.setAttribute(a, nv);
      }
    }
    if (el.tagName === 'INPUT') {
      var type = (el.getAttribute('type') || '').toLowerCase();
      if (type === 'button' || type === 'submit' || type === 'reset') {
        var val = el.value;
        var nval = translateString(val);
        if (nval !== val) el.value = nval;
      }
    }
  }

  function translateTree(root) {
    if (!root || !state.trie) return;
    if (root.nodeType === 3) { translateTextNode(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if (root.nodeType === 1) {
      if (skipNode(root)) return;
      translateElementAttributes(root);
    }
    var stack = [root];
    while (stack.length) {
      var node = stack.pop();
      if (node.nodeType === 1 && skipNode(node) && node !== root) continue;
      if (node.nodeType === 3) { translateTextNode(node); continue; }
      if (!node.childNodes) continue;
      if (node.nodeType === 1 && node !== root) translateElementAttributes(node);
      for (var i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i]);
    }
  }

  function translateHead() {
    if (!state.trie) return;
    var t = document.title;
    if (t) {
      var nt = translateString(t);
      if (nt !== t) document.title = nt;
    }
    var metas = document.querySelectorAll('meta[name="description"],meta[property="og:title"],meta[property="og:description"],meta[name="twitter:title"],meta[name="twitter:description"]');
    for (var i = 0; i < metas.length; i++) {
      var v = metas[i].getAttribute('content');
      if (!v) continue;
      var nv = translateString(v);
      if (nv !== v) metas[i].setAttribute('content', nv);
    }
  }

  function applyAll() {
    syncSwitcher();
    if (!state.trie) return;
    translateHead();
    translateTree(document.body);
    var title = document.querySelector('title');
    if (title) translateTree(title);
  }

  var observer = null;
  function startObserver() {
    if (!document.body || observer) return;
    observer = new MutationObserver(function (muts) {
      if (!state.trie) return;
      for (var i = 0; i < muts.length; i++) {
        var m = muts[i];
        if (m.type === 'childList') {
          for (var j = 0; j < m.addedNodes.length; j++) translateTree(m.addedNodes[j]);
        } else if (m.type === 'characterData') {
          translateTextNode(m.target);
        } else if (m.type === 'attributes' && m.target) {
          translateElementAttributes(m.target);
        }
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ATTRS.concat(['value'])
    });
  }

  window.ChuantuI18n = {
    lang: lang,
    registry: REG,
    switchUrl: switchUrl,
    t: function (s) { return translateString(s); },
    refresh: applyAll
  };

  function init() {
    syncSwitcher();
    startObserver();
    if (lang === 'zh') return;

    fetch('../assets/i18n/' + encodeURIComponent(lang) + '.json', { credentials: 'same-origin' })
      .then(function (res) {
        if (!res.ok) throw new Error('i18n ' + res.status);
        return res.json();
      })
      .then(function (dict) {
        state.dict = dict;
        state.trie = buildTrie(dict);
        buildTemplates(dict);
        applyAll();
      })
      .catch(function (err) {
        if (window.console && console.warn) console.warn('[i18n] load failed:', err);
      });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();