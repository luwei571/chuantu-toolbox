/* chuantu.de 图片工具箱 —— 全部在浏览器本地 Canvas / WebGL 处理，不上传服务器 */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var enc = new TextEncoder();
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function bytes(n) { n = Number(n) || 0; if (n < 1024) return n + ' B'; if (n < 1048576) return (n / 1024).toFixed(1) + ' KB'; return (n / 1048576).toFixed(2) + ' MB'; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function num(v, d) { var n = Number(v); return Number.isFinite(n) ? n : (d || 0); }
  function hexToRgb(h) {
    h = String(h || '#000000').replace('#', '');
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    var n = parseInt(h, 16) || 0;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbToHex(r, g, b) { return '#' + [r, g, b].map(function (x) { return clamp(Math.round(x), 0, 255).toString(16).padStart(2, '0'); }).join('').toUpperCase(); }
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b), h = 0, s = 0, l = (max + min) / 2;
    if (max !== min) {
      var d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    return [Math.round(h * 360), Math.round(s * 100), Math.round(l * 100)];
  }
  function makeCanvas(w, h) { var c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }
  function fillBg(c, bg) { var x = c.getContext('2d'); x.fillStyle = bg || '#FFFFFF'; x.fillRect(0, 0, c.width, c.height); return x; }
  function canvasToBlob(c, mime, q) {
    return new Promise(function (resolve, reject) {
      c.toBlob(function (b) { if (b) resolve(b); else reject(new Error('浏览器无法编码为 ' + mime + '，请换一种输出格式')); }, mime, q);
    });
  }
  // 旧站 PNG 由 PHP GD/libpng 按 0~9 级压缩；浏览器 Canvas 不能指定 zlib 级别，
  // 这里用本地打包的 fflate 自己写 PNG 容器（渐进过滤 + zlibSync(level)），还原 PNG 压缩级别。
  var PNG_CRC_TABLE = null;
  function pngCrc32(bytes) {
    if (!PNG_CRC_TABLE) {
      PNG_CRC_TABLE = new Uint32Array(256);
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        PNG_CRC_TABLE[n] = c >>> 0;
      }
    }
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) crc = PNG_CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }
  function pngChunk(type, data) {
    var out = new Uint8Array(12 + data.length), dv = new DataView(out.buffer);
    dv.setUint32(0, data.length);
    for (var i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    dv.setUint32(8 + data.length, pngCrc32(out.subarray(4, 8 + data.length)));
    return out;
  }
  function pngPaeth(a, b, c) {
    var p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    return (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
  }
  function encodePngBytes(canvas, level) {
    var w = canvas.width, h = canvas.height;
    if (!w || !h) throw new Error('图片尺寸为空，无法编码 PNG');
    var fl = (typeof window !== 'undefined' && window.fflate) || null;
    if (!fl || !fl.zlibSync) throw new Error('PNG 编码组件未加载');
    var lv = clamp(Math.round(num(level, 9)), 0, 9);
    var data = canvas.getContext('2d').getImageData(0, 0, w, h).data;
    var opaque = true;
    for (var i = 3; i < data.length; i += 4) { if (data[i] !== 255) { opaque = false; break; } }
    var bpp = opaque ? 3 : 4, colorType = opaque ? 2 : 6, stride = w * bpp;
    var pix = new Uint8Array(w * h * bpp);
    if (opaque) {
      for (var p = 0, q = 0; p < data.length; p += 4) { pix[q++] = data[p]; pix[q++] = data[p + 1]; pix[q++] = data[p + 2]; }
    } else {
      pix.set(data);
    }
    var raw = new Uint8Array((stride + 1) * h);
    var cand = [new Uint8Array(stride), new Uint8Array(stride), new Uint8Array(stride), new Uint8Array(stride), new Uint8Array(stride)];
    var scores = [0, 0, 0, 0, 0];
    for (var y = 0; y < h; y++) {
      var off = y * stride, upOff = off - stride;
      scores[0] = scores[1] = scores[2] = scores[3] = scores[4] = 0;
      for (var x = 0; x < stride; x++) {
        var cur = pix[off + x];
        var left = x >= bpp ? pix[off + x - bpp] : 0;
        var up = y > 0 ? pix[upOff + x] : 0;
        var ul = (x >= bpp && y > 0) ? pix[upOff + x - bpp] : 0;
        var f0 = cur;
        var f1 = (cur - left) & 255;
        var f2 = (cur - up) & 255;
        var f3 = (cur - ((left + up) >> 1)) & 255;
        var f4 = (cur - pngPaeth(left, up, ul)) & 255;
        cand[0][x] = f0; cand[1][x] = f1; cand[2][x] = f2; cand[3][x] = f3; cand[4][x] = f4;
        scores[0] += f0 < 128 ? f0 : 256 - f0;
        scores[1] += f1 < 128 ? f1 : 256 - f1;
        scores[2] += f2 < 128 ? f2 : 256 - f2;
        scores[3] += f3 < 128 ? f3 : 256 - f3;
        scores[4] += f4 < 128 ? f4 : 256 - f4;
      }
      var best = 0;
      for (var s = 1; s < 5; s++) if (scores[s] < scores[best]) best = s;
      var rowOff = y * (stride + 1);
      raw[rowOff] = best;
      raw.set(cand[best], rowOff + 1);
    }
    var compressed = fl.zlibSync(raw, { level: lv });
    var ihdr = new Uint8Array(13), dv = new DataView(ihdr.buffer);
    dv.setUint32(0, w); dv.setUint32(4, h);
    ihdr[8] = 8; ihdr[9] = colorType; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
    return new Blob([
      new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      pngChunk('IHDR', ihdr),
      pngChunk('IDAT', compressed),
      pngChunk('IEND', new Uint8Array(0)),
    ], { type: 'image/png' });
  }
  function canvasToPngBlob(c, level) {
    return new Promise(function (resolve, reject) {
      setTimeout(function () {
        try {
          if (typeof window === 'undefined' || !window.fflate) {
            // 兼容极端情况下静态资源未加载完的旧路径
            c.toBlob(function (b) { if (b) resolve(b); else reject(new Error('浏览器无法编码 PNG')); }, 'image/png');
            return;
          }
          resolve(encodePngBytes(c, level));
        } catch (err) { reject(err); }
      }, 0);
    });
  }
  function loadImageFile(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { resolve({ file: file, name: file.name, img: img, width: img.naturalWidth, height: img.naturalHeight, url: url }); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('无法读取图片「' + file.name + '」，可能文件已损坏或格式不受浏览器支持')); };
      img.src = url;
    });
  }
  function baseName(name) { return String(name || 'image').replace(/\.[^.]+$/, '') || 'image'; }
  function targetPixels(w, h) { if (w * h > 40000000) throw new Error('图片像素过大（' + w + '×' + h + '），浏览器端请先缩小到 4000 万像素以内'); }

  var MIME_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

  // ---------------- 工具定义（与旧站 toolbox_lib.php 保持一致） ----------------
  function tool(id, name, glyph, group, desc, fields, extra) {
    return Object.assign({ id: id, name: name, glyph: glyph, group: group, desc: desc, fields: fields || [] }, extra || {});
  }
  function sel(options) { return Object.keys(options).map(function (k) { return [k, options[k]]; }); }
  var POS = { lt: '左上', tc: '上中', tr: '右上', ml: '左中', mc: '正中', mr: '右中', bl: '左下', bc: '下中', br: '右下', free: '自由位置（按百分比）' };

  var TOOLS = [
    tool('compress', '压缩图片', '压', '基础处理', '压低 JPG/WebP 质量、提高 PNG 压缩率，在肉眼看不出差别的前提下把体积压下来。', [
      { type: 'number', name: 'quality', label: 'JPG / WebP 质量', def: 82, min: 30, max: 100, step: 1, hint: '70~85 基本看不出差别；PNG 按「PNG 压缩级别」无损重编码' },
      { type: 'select', name: 'png_level', label: 'PNG 压缩级别', def: '9', options: sel({ '6': '6（快）', '9': '9（体积最小）' }) }
    ], { note: '动图 GIF 处理后只会保留第一帧；需要保留动画请用原图。' }),
    tool('resize', '调整尺寸', '尺', '基础处理', '按像素、按百分比或限制最长边来缩放，默认等比，不会把图拉变形。', [
      { type: 'select', name: 'mode', label: '缩放方式', def: 'pixel', options: sel({ pixel: '按像素（宽/高）', percent: '按百分比', longest: '限制最长边' }) },
      { type: 'number', name: 'width', label: '宽（像素）', def: 0, min: 0, max: 20000, step: 1, hint: '填 0 = 按高度等比算' },
      { type: 'number', name: 'height', label: '高（像素）', def: 0, min: 0, max: 20000, step: 1, hint: '填 0 = 按宽度等比算' },
      { type: 'number', name: 'percent', label: '按百分比（%）', def: 50, min: 1, max: 400, step: 1 },
      { type: 'number', name: 'longest', label: '最长边不超过（像素）', def: 1600, min: 16, max: 20000, step: 1 },
      { type: 'checkbox', name: 'upscale', label: '允许把小图放大', def: 0 }
    ], { note: '放大不会增加真实细节，只是插值。右侧实时预览可拖动边框或四角调整输出尺寸（保持等比，鼠标和触屏均可）。' }),
    tool('crop', '裁剪图片', '裁', '基础处理', '按固定比例裁成方形/横图/竖图，或者直接在右侧预览图上拖动鼠标框选裁剪，左侧像素值会自动同步。', [
      { type: 'select', name: 'ratio', label: '比例', def: 'free', options: sel({ free: '自由裁剪（按下面像素）', '1:1': '1:1 方形', '4:3': '4:3', '3:4': '3:4', '16:9': '16:9', '9:16': '9:16', '3:2': '3:2', '2:3': '2:3' }) },
      { type: 'select', name: 'anchor', label: '裁切位置', def: 'center', options: sel({ center: '居中', top: '靠上', bottom: '靠下', left: '靠左', right: '靠右' }) },
      { type: 'number', name: 'x', label: '起点 X', def: 0, min: 0, max: 20000, step: 1, hint: '可拖动右侧预览框，坐标自动同步' },
      { type: 'number', name: 'y', label: '起点 Y', def: 0, min: 0, max: 20000, step: 1 },
      { type: 'number', name: 'w', label: '宽', def: 0, min: 0, max: 20000, step: 1, hint: '拖动右侧边框或四角可调整' },
      { type: 'number', name: 'h', label: '高', def: 0, min: 0, max: 20000, step: 1 }
    ], { note: '右侧预览图可直接拖拽裁剪：在框外拖动可重新框选，在框内拖动可移动，拖边框或四角可缩放；左侧数值也会同步更新。' }),
    tool('rotate', '旋转与翻转', '转', '基础处理', '把拍歪的照片转正，或者做水平 / 垂直镜像。', [
      { type: 'select', name: 'angle', label: '旋转', def: '90', options: sel({ '0': '不旋转', '90': '顺时针 90°', '180': '180°', '270': '顺时针 270°' }) },
      { type: 'select', name: 'flip', label: '翻转', def: 'none', options: sel({ none: '不翻转', h: '水平镜像', v: '垂直镜像', both: '水平 + 垂直' }) }
    ]),
    tool('convert', '格式转换', '转', '基础处理', '在 JPG / PNG / WebP 之间互转，透明图转 JPG 时可指定垫底色。', [
      { type: 'select', name: 'format', label: '转成', def: 'jpg', options: sel({ jpg: 'JPG', png: 'PNG（保留透明）', webp: 'WebP' }) },
      { type: 'number', name: 'quality', label: '质量（JPG/WebP）', def: 85, min: 30, max: 100, step: 1 },
      { type: 'color', name: 'bg', label: '底色（透明转 JPG 用）', def: '#FFFFFF' }
    ], { note: '浏览器端无法编码 GIF / BMP，旧站的 GIF、BMP 输出已舍弃，仅保留 JPG / PNG / WebP。' }),
    tool('exif', '去除照片隐私', '净', '基础处理', '把照片重新保存一遍，把相机型号、拍摄时间、GPS 坐标、修图软件等信息全部清掉。', [
      { type: 'number', name: 'quality', label: 'JPG 质量', def: 92, min: 30, max: 100, step: 1, hint: '想少损失画质就用 90 以上' }
    ], { note: 'Canvas 重新编码天然不写入 EXIF；JPG 会有极轻微的二次压缩损失。' }),

    tool('watermark', '加水印', '印', '美化编辑', '文字水印或图片水印，可直接在预览图上拖动位置，鼠标和触屏都能用。', [
      { type: 'select', name: 'type', label: '水印类型', def: 'text', options: sel({ text: '文字水印', image: '图片水印（下面选择 PNG）' }) },
      { type: 'file', name: 'wm_file', label: '水印图片（PNG）', accept: 'image/png,image/*' },
      { type: 'textarea', name: 'text', label: '水印文字', def: 'chuantu.de', rows: 2, hint: '支持中文和多行（浏览器字体渲染，旧站服务端字体不支持中文）' },
      { type: 'number', name: 'font_size', label: '字号（px）', def: 28, min: 8, max: 300, step: 1 },
      { type: 'color', name: 'color', label: '文字颜色', def: '#FFFFFF' },
      { type: 'number', name: 'opacity', label: '文字透明度（%）', def: 65, min: 5, max: 100, step: 1 },
      { type: 'select', name: 'position', label: '位置', def: 'br', options: sel(POS) },
      { type: 'number', name: 'margin', label: '边距（px）', def: 18, min: 0, max: 500, step: 1 },
      { type: 'number', name: 'wx', label: '自由位置 X（占宽度 %）', def: 70, min: 0, max: 100, step: 0.1 },
      { type: 'number', name: 'wy', label: '自由位置 Y（占高度 %）', def: 90, min: 0, max: 100, step: 0.1 },
      { type: 'number', name: 'wm_scale', label: '图片水印宽度（占主图 %）', def: 28, min: 5, max: 100, step: 1 },
      { type: 'number', name: 'wm_opacity', label: '图片水印透明度（%）', def: 85, min: 5, max: 100, step: 1 }
    ], { note: '右侧实时预览：在图片上点击可把水印放到该处，按住水印拖动可移动位置；拖动后「位置」会自动切到自由位置。' }),
    tool('round', '圆角 / 圆形', '圆', '美化编辑', '给图片加圆角，或者直接切成内切椭圆/圆形头像，可输出透明 PNG 或指定底色 JPG。', [
      { type: 'number', name: 'radius', label: '圆角半径（px）', def: 24, min: 0, max: 2000, step: 1, hint: '填 0 = 按整张图切内切椭圆（正方形则是圆形头像）' },
      { type: 'select', name: 'bgmode', label: '四角底色', def: 'transparent', options: sel({ transparent: '透明（输出 PNG）', color: '指定颜色' }) },
      { type: 'color', name: 'bg', label: '底色', def: '#FFFFFF' }
    ]),
    tool('adjust', '调色与滤镜', '调', '美化编辑', '亮度、对比度、灰度、反色、复古、模糊、锐化、马赛克，一次勾选组合生效。', [
      { type: 'number', name: 'brightness', label: '亮度', def: 0, min: -100, max: 100, step: 1 },
      { type: 'number', name: 'contrast', label: '对比度', def: 0, min: -100, max: 100, step: 1 },
      { type: 'number', name: 'blur', label: '模糊强度', def: 0, min: 0, max: 5, step: 1 },
      { type: 'number', name: 'mosaic', label: '整图马赛克块（px）', def: 0, min: 0, max: 80, step: 1 },
      { type: 'checkbox', name: 'grayscale', label: '黑白', def: 0 },
      { type: 'checkbox', name: 'sepia', label: '复古（棕褐）', def: 0 },
      { type: 'checkbox', name: 'invert', label: '反色', def: 0 },
      { type: 'checkbox', name: 'sharpen', label: '锐化', def: 0 }
    ]),
    tool('border', '边框 / 留白', '框', '美化编辑', '给图片加一圈纯色边框或画布留白，方便做封面、排版配图。', [
      { type: 'number', name: 'width', label: '边框宽度（px）', def: 20, min: 1, max: 2000, step: 1 },
      { type: 'color', name: 'color', label: '边框颜色', def: '#FFFFFF' },
      { type: 'select', name: 'mode', label: '方式', def: 'out', options: sel({ out: '向外扩展画布（不压原图）', in: '画在原图内侧（会盖住边缘）' }) }
    ]),
    tool('bgfill', 'PNG 加背景色', '垫', '美化编辑', '给透明 PNG（抠图、logo、印章）垫一层纯色底，输出不透明的 JPG 或 PNG。', [
      { type: 'color', name: 'bg', label: '底色', def: '#FFFFFF' },
      { type: 'select', name: 'format', label: '输出', def: 'jpg', options: sel({ jpg: 'JPG（体积小，适合网页）', png: 'PNG（无损）' }) },
      { type: 'number', name: 'quality', label: 'JPG 质量', def: 92, min: 50, max: 100, step: 1 }
    ]),
    tool('mosaic', '局部打码', '码', '美化编辑', '在预览图上直接拖动框选要遮挡的区域，实时看到马赛克或模糊效果。', [
      { type: 'select', name: 'mode', label: '打码方式', def: 'mosaic', options: sel({ mosaic: '马赛克方块', blur: '高斯模糊' }) },
      { type: 'select', name: 'area', label: '范围', def: 'manual', options: sel({ manual: '手动区域（可拖拽框选）', all: '整张图' }) },
      { type: 'number', name: 'x', label: '起点 X', def: 0, min: 0, max: 20000, step: 1, hint: '可直接拖动右侧选区，自动同步' },
      { type: 'number', name: 'y', label: '起点 Y', def: 0, min: 0, max: 20000, step: 1 },
      { type: 'number', name: 'w', label: '宽', def: 0, min: 0, max: 20000, step: 1, hint: '拖动边框或四角可缩放' },
      { type: 'number', name: 'h', label: '高', def: 0, min: 0, max: 20000, step: 1 },
      { type: 'number', name: 'block', label: '方块大小 / 模糊强度', def: 14, min: 2, max: 200, step: 1 }
    ], { note: '拖动右侧选区可移动，拖动边框或四角可缩放；在选区外拖动可重新框选。选「整张图」时实时预览整图效果。' }),

    tool('merge', '拼长图', '拼', '组合工具', '多张图纵向或横向拼成一张，可拖动缩略图调整顺序，并实时预览拼接效果。', [
      { type: 'select', name: 'direction', label: '方向', def: 'v', options: sel({ v: '纵向拼（长图）', h: '横向拼' }) },
      { type: 'number', name: 'width', label: '统一宽度（px）', def: 0, min: 0, max: 20000, step: 1, hint: '0 = 用最宽那张的宽度' },
      { type: 'number', name: 'gap', label: '间隔（px）', def: 8, min: 0, max: 200, step: 1 },
      { type: 'color', name: 'bg', label: '底色', def: '#FFFFFF' }
    ], { multi: true, note: '至少选 2 张（按住 Ctrl 多选）；选好后在左侧缩略图上按住拖动即可调整顺序，右侧实时预览拼接结果。拼图总像素超过 4000 万时无法生成。' }),
    tool('split', '切图 / 九宫格', '切', '组合工具', '把一张图按行、列均匀切成多块，做九宫格朋友圈或电商轮播。', [
      { type: 'number', name: 'rows', label: '切成几行', def: 3, min: 1, max: 12, step: 1 },
      { type: 'number', name: 'cols', label: '切成几列', def: 3, min: 1, max: 12, step: 1 }
    ], { note: '右侧实时预览会画出切分线（蓝线为切分位置），改行列数立刻看到分块效果。会一次生成多张（保持原图格式），结果区可以逐张下载或打包下载 ZIP。' }),

    tool('emboss', '浮雕画', '浮', '滤镜特效', '把照片压成有凸起质感的浮雕效果，适合做封面底纹、印章式配图。', [
      { type: 'checkbox', name: 'gray', label: '再转成单色（更干净）', def: 1 },
      { type: 'checkbox', name: 'invert', label: '反转（凹进去）', def: 0 }
    ]),
    tool('edge', '边缘检测', '边', '滤镜特效', '只留下物体的轮廓线，做出线稿、速写底稿的感觉。', [
      { type: 'select', name: 'look', label: '效果', def: 'light', options: sel({ light: '白底黑线（像线稿）', dark: '黑底亮线（像霓虹）' }) }
    ]),
    tool('sketch', '铅笔素描', '笔', '滤镜特效', '把照片做成铅笔手绘的样子：轮廓加深、色块压淡。', [
      { type: 'number', name: 'soften', label: '线条柔和度（1~3）', def: 2, min: 1, max: 3, step: 1 },
      { type: 'checkbox', name: 'keep_color', label: '保留原图颜色（只叠线稿）', def: 0 }
    ]),
    tool('duotone', '双色调', '双', '滤镜特效', '把照片压成两种颜色，暗部一个色、亮部一个色，很出海报感。', [
      { type: 'color', name: 'dark', label: '暗部颜色', def: '#1B3A5C' },
      { type: 'color', name: 'light', label: '亮部颜色', def: '#F4C95D' }
    ]),
    tool('woodcut', '版画效果', '版', '滤镜特效', '按亮度一刀切成黑白两块，做成老式木刻版画、剪纸的样子。', [
      { type: 'number', name: 'threshold', label: '分界亮度（%）', def: 50, min: 5, max: 95, step: 1, hint: '越大黑色块越多' },
      { type: 'checkbox', name: 'invert', label: '黑白反转', def: 0 }
    ]),
    tool('aged', '老化 / 绿化', '旧', '滤镜特效', '给照片压一层年代色，做旧照片、老海报、绿色胶片的感觉。', [
      { type: 'select', name: 'tone', label: '色调', def: 'brown', options: sel({ brown: '老照片（棕）', green: '绿化（军绿）', blue: '胶片（冷蓝）' }) },
      { type: 'number', name: 'strength', label: '强度（%）', def: 55, min: 10, max: 100, step: 1 }
    ]),
    tool('dither', '抖动 / 网格化', '点', '滤镜特效', '把照片打成点阵、低色数的网格效果，复古像素风、印刷网点风。', [
      { type: 'select', name: 'levels', label: '色阶数', def: '4', options: sel({ '2': '2 级（纯黑白网点）', '4': '4 级', '8': '8 级', '16': '16 级（细腻）' }) },
      { type: 'number', name: 'maxpx', label: '处理边长上限（px）', def: 1400, min: 200, max: 2400, step: 100 }
    ]),
    tool('noise', '加噪点', '噪', '滤镜特效', '往画面上撒颗粒感噪点，做胶片质感、掩盖轻微色带或水印。', [
      { type: 'number', name: 'strength', label: '噪点密度', def: 20, min: 1, max: 200, step: 1, hint: '20 ≈ 每 500 个像素撒 1 个点' },
      { type: 'checkbox', name: 'colorful', label: '彩色噪点（不勾是黑白颗粒）', def: 0 }
    ]),

    tool('solidbg', '纯色 / 渐变背景图', '底', '生成素材', '不用上传图片，直接指定尺寸和颜色，生成纯色或渐变背景图，做封面垫底、占位图。', [
      { type: 'select', name: 'mode', label: '类型', def: 'solid', options: sel({ solid: '纯色', gradient: '竖向渐变', gradient_h: '横向渐变' }) },
      { type: 'color', name: 'color1', label: '主色', def: '#F2F5F9' },
      { type: 'color', name: 'color2', label: '渐变的另一头', def: '#C9D6E8' },
      { type: 'number', name: 'width', label: '宽（px）', def: 1200, min: 1, max: 8000, step: 1 },
      { type: 'number', name: 'height', label: '高（px）', def: 800, min: 1, max: 8000, step: 1 }
    ], { nofile: true, note: '输出 PNG，可直接当占位图、纯色壁纸、活动背景。' }),
    tool('iconpack', '多尺寸图标', '标', '生成素材', '一张方图，一次生成网页 favicon、iOS/Android 图标等一整套尺寸，还顺手生成 .ico。', [
      { type: 'select', name: 'preset', label: '要哪一套', def: 'web', options: sel({ web: '网页（16 / 32 / 48 + favicon.ico）', mobile: '移动端（180 / 192 / 512）', all: '全部（16 / 24 / 32 / 48 / 64 / 128 / 180 / 192 / 512 + .ico）' }) },
      { type: 'color', name: 'bg', label: '补边底色', def: '#FFFFFF' },
      { type: 'checkbox', name: 'transparent', label: '用透明底补边', def: 1 }
    ], { note: '原图不是正方形时等比放入方框并用底色/透明补边；favicon.ico 内嵌 16/32/48 PNG 图标。' }),
    tool('palette', '吸管取色', '吸', '基础处理', '上传图片后点击或按住拖动取色，实时读出该点的 HEX / RGB / HSL 色值，松手记录颜色。', [], { palette: true, note: '点击或按住拖动都可以取色，拖过的地方实时显示颜色；松手后记入下方历史色块，半透明区域会同时给出叠白/叠黑后的不透明色值。' }),
    tool('barcode', '条码批量生成', '码', '生成素材', '贴一批编号，一次生成整页条码标签：可排成 A4 分页直接打印，也可拼成一张长图。', [
      { type: 'textarea', name: 'data', label: '条码数据（一行一条，最多 50 条）', def: '', rows: 4, placeholder: '一行一条编号', hint: '一行一条，别夹空格或逗号；示例：6901234567892 换行再写下一条' },
      { type: 'select', name: 'type', label: '条码类型', def: 'code128', options: sel({ code128: 'Code 128（字母数字都行，最通用）', ean13: 'EAN-13（13 位，商品条码）', ean8: 'EAN-8（8 位，小包装）', upca: 'UPC-A（12 位，北美商品）', code39: 'Code 39（大写字母+数字，仓储常用）' }) },
      { type: 'number', name: 'bar_width', label: '最细条宽度（px）', def: 2, min: 1, max: 8, step: 1 },
      { type: 'number', name: 'bar_height', label: '条码高度（px）', def: 120, min: 30, max: 400, step: 10 },
      { type: 'number', name: 'margin', label: '四周留白（px）', def: 20, min: 4, max: 200, step: 4 },
      { type: 'checkbox', name: 'show_text', label: '在条码下方显示内容', def: 1 },
      { type: 'number', name: 'text_size', label: '文字大小（px）', def: 20, min: 8, max: 72, step: 1 },
      { type: 'select', name: 'output', label: '输出方式', def: 'sheet', options: sel({ sheet: 'A4 分页拼版（300dpi，可直接打印）', strip: '单张长图（竖向排开，截图/网页用）' }) },
      { type: 'number', name: 'cols', label: 'A4 每行放几个', def: 3, min: 1, max: 8, step: 1 },
      { type: 'checkbox', name: 'auto_check', label: 'EAN / UPC 缺校验位时自动补上', def: 1 }
    ], { nofile: true, note: 'Code 128 统一用 Code B（ASCII 32–126）；EAN/UPC 缺校验位自动补，满位但校验不对会报错。' }),
    tool('targetsize', '压缩到指定大小', 'K', '基础处理', '指定目标体积（比如 100 KB），自动反复试压到接近这个值，适合论坛、投稿、邮件附件。', [
      { type: 'number', name: 'target_kb', label: '目标大小（KB）', def: 100, min: 5, max: 5000, step: 1 },
      { type: 'select', name: 'format', label: '输出格式', def: 'auto', options: sel({ auto: '自动（按原格式，透明图转 JPG 垫白底）', jpg: 'JPG', webp: 'WebP' }) },
      { type: 'checkbox', name: 'allow_shrink', label: '只降质量还是不够时，允许缩尺寸', def: 1 }
    ], { note: '尺寸越大的图越难压到小体积；如果选了不缩尺寸，目标值可能达不到，结果会给出实际大小。' })
  ];

  var TOOL_MAP = {};
  TOOLS.forEach(function (t) { TOOL_MAP[t.id] = t; });
  function applyToolboxConfig(cfg) {
    cfg = cfg && typeof cfg === 'object' ? cfg : null;
    if (!cfg) return;
    var out = [];
    TOOLS.forEach(function (t, idx) {
      var c = cfg[t.id];
      if (c && c.enabled === false) return;
      var nt = Object.assign({}, t);
      if (c && c.name) nt.name = String(c.name);
      var sort = c && typeof c.sort === 'number' ? c.sort : 1000 + idx;
      out.push({ t: nt, sort: sort, idx: idx });
    });
    out.sort(function (a, b) { return a.sort - b.sort || a.idx - b.idx; });
    var next = out.map(function (x) { return x.t; });
    TOOLS.length = 0;
    next.forEach(function (t) { TOOLS.push(t); });
    TOOL_MAP = {};
    TOOLS.forEach(function (t) { TOOL_MAP[t.id] = t; });
  }

  // ---------------- 公共处理函数 ----------------
  function getFilteredCanvas(src, filter) {
    var c = makeCanvas(src.width, src.height), x = c.getContext('2d');
    if (filter) x.filter = filter;
    x.drawImage(src, 0, 0);
    return c;
  }
  function pixelateRegion(ctx, sx, sy, sw, sh, blockW, blockH) {
    if (sw <= 0 || sh <= 0) return;
    var cols = Math.max(1, Math.ceil(sw / blockW)), rows = Math.max(1, Math.ceil(sh / blockH));
    var tmp = makeCanvas(cols, rows), tx = tmp.getContext('2d');
    tx.imageSmoothingEnabled = true;
    tx.drawImage(ctx.canvas, sx, sy, sw, sh, 0, 0, cols, rows);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tmp, 0, 0, cols, rows, sx, sy, sw, sh);
    ctx.restore();
  }
  function convolve3(src, kernel, options) {
    options = options || {};
    var w = src.width, h = src.height;
    var sc = src.getContext('2d').getImageData(0, 0, w, h), sd = sc.data;
    var out = makeCanvas(w, h), oc = out.getContext('2d'), od = oc.createImageData(w, h), dd = od.data;
    var k = kernel, bias = options.bias || 0, divisor = options.divisor || 1;
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var idx = (y * w + x) * 4;
        if (options.gray) {
          var acc = 0;
          for (var ky = -1; ky <= 1; ky++) for (var kx = -1; kx <= 1; kx++) {
            var yy = clamp(y + ky, 0, h - 1), xx = clamp(x + kx, 0, w - 1);
            var j = (yy * w + xx) * 4;
            var lum = 0.299 * sd[j] + 0.587 * sd[j + 1] + 0.114 * sd[j + 2];
            acc += lum * k[(ky + 1) * 3 + (kx + 1)];
          }
          var v0 = clamp(acc / divisor + bias, 0, 255);
          if (options.invert) v0 = 255 - v0;
          dd[idx] = dd[idx + 1] = dd[idx + 2] = v0; dd[idx + 3] = 255;
        } else {
          var r = 0, g = 0, b = 0;
          for (var yy2 = -1; yy2 <= 1; yy2++) for (var xx2 = -1; xx2 <= 1; xx2++) {
            var y2 = clamp(y + yy2, 0, h - 1), x2 = clamp(x + xx2, 0, w - 1);
            var j2 = (y2 * w + x2) * 4, kv = k[(yy2 + 1) * 3 + (xx2 + 1)];
            r += sd[j2] * kv; g += sd[j2 + 1] * kv; b += sd[j2 + 2] * kv;
          }
          if (options.invert) { r = 255 * divisor - r; g = 255 * divisor - g; b = 255 * divisor - b; }
          dd[idx] = clamp(r / divisor + bias, 0, 255);
          dd[idx + 1] = clamp(g / divisor + bias, 0, 255);
          dd[idx + 2] = clamp(b / divisor + bias, 0, 255);
          dd[idx + 3] = sd[idx + 3];
        }
      }
    }
    oc.putImageData(od, 0, 0);
    return out;
  }
  function mapPixels(src, fn) {
    var w = src.width, h = src.height;
    var out = makeCanvas(w, h), oc = out.getContext('2d');
    var img = oc.createImageData(w, h), sd = src.getContext('2d').getImageData(0, 0, w, h), dd = img.data, d = sd.data;
    for (var i = 0; i < d.length; i += 4) {
      var p = { r: d[i], g: d[i + 1], b: d[i + 2], a: d[i + 3] };
      fn(p, i / 4, w, h);
      dd[i] = clamp(p.r, 0, 255); dd[i + 1] = clamp(p.g, 0, 255); dd[i + 2] = clamp(p.b, 0, 255); dd[i + 3] = p.a;
    }
    oc.putImageData(img, 0, 0);
    return out;
  }

  // ---------------- 与旧站 PHP GD / toolbox_ops.php 对齐的像素算法 ----------------
  // 旧站不是纯前端：滤镜与调色最终都由服务端 PHP GD 处理。这里把关键实现逐条移植到 Canvas，
  // 保证浏览器导出效果与旧站一致（亮度/对比度、卷积核、高斯模糊、调色板映射、抖动矩阵等）。
  function phpRound(v) { return v < 0 ? -Math.round(-v) : Math.round(v); }
  function gdByte(v) { v = Math.floor(v); return v < 0 ? 0 : v > 255 ? 255 : v; }
  function gdGrayPixel(r, g, b) { return (0.299 * r + 0.587 * g + 0.114 * b) | 0; }
  function cloneCanvas(src) {
    var c = makeCanvas(src.width, src.height), x = c.getContext('2d'); x.drawImage(src, 0, 0); return c;
  }
  function flattenWhite(src) {
    var c = makeCanvas(src.width, src.height), x = fillBg(c, '#FFFFFF'); x.drawImage(src, 0, 0); return c;
  }
  function srcKind(file) {
    var t = (file && file.type) || '', n = String((file && file.name) || '').toLowerCase();
    if (t === 'image/jpeg' || /\.jpe?g$/.test(n)) return 'jpg';
    if (t === 'image/png' || /\.png$/.test(n)) return 'png';
    if (t === 'image/webp' || /\.webp$/.test(n)) return 'webp';
    return 'other';
  }
  function srcExt(file) {
    var k = srcKind(file); return k === 'other' ? 'png' : k;
  }
  function srcMime(file) {
    var k = srcKind(file); return k === 'jpg' ? 'image/jpeg' : k === 'webp' ? 'image/webp' : 'image/png';
  }
  async function encodeSourceCanvas(canvas, srcFile, quality) {
    var kind = srcKind(srcFile), ext = kind === 'other' ? 'png' : kind, mime = kind === 'other' ? 'image/png' : srcMime(srcFile);
    var c = canvas;
    if (mime === 'image/jpeg') c = flattenWhite(canvas);
    var q = clamp(num(quality, 92), 0, 100) / 100;
    return { blob: await canvasToBlob(c, mime, mime === 'image/png' ? undefined : q), ext: ext, mime: mime };
  }
  function transformCanvas(src, fn) {
    var w = src.width, h = src.height, out = makeCanvas(w, h), oc = out.getContext('2d');
    var img = oc.createImageData(w, h), sd = src.getContext('2d').getImageData(0, 0, w, h).data, dd = img.data;
    for (var i = 0; i < sd.length; i += 4) fn(sd, dd, i);
    oc.putImageData(img, 0, 0);
    return out;
  }
  function gdGrayCanvas(src) {
    return transformCanvas(src, function (s, d, i) {
      var v = gdGrayPixel(s[i], s[i + 1], s[i + 2]);
      d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = s[i + 3];
    });
  }
  function gdBrightnessCanvas(src, offset) {
    offset = Math.round(num(offset, 0));
    if (!offset) return cloneCanvas(src);
    return transformCanvas(src, function (s, d, i) {
      d[i] = clamp(s[i] + offset, 0, 255); d[i + 1] = clamp(s[i + 1] + offset, 0, 255); d[i + 2] = clamp(s[i + 2] + offset, 0, 255); d[i + 3] = s[i + 3];
    });
  }
  function gdContrastCanvas(src, arg) {
    // 与 libgd gdImageContrast 一致：contrast = ((100 - arg) / 100)^2，按中心 127.5 缩放
    var f = Math.pow((100 - num(arg, 0)) / 100, 2);
    if (Math.abs(f - 1) < 1e-9) return cloneCanvas(src);
    return transformCanvas(src, function (s, d, i) {
      for (var c = 0; c < 3; c++) d[i + c] = gdByte(((s[i + c] / 255 - 0.5) * f + 0.5) * 255);
      d[i + 3] = s[i + 3];
    });
  }
  function gdColorizeCanvas(src, dr, dg, db) {
    dr = Math.round(dr); dg = Math.round(dg); db = Math.round(db);
    if (!dr && !dg && !db) return cloneCanvas(src);
    return transformCanvas(src, function (s, d, i) {
      d[i] = clamp(s[i] + dr, 0, 255); d[i + 1] = clamp(s[i + 1] + dg, 0, 255); d[i + 2] = clamp(s[i + 2] + db, 0, 255); d[i + 3] = s[i + 3];
    });
  }
  function gdNegateCanvas(src) {
    return transformCanvas(src, function (s, d, i) {
      d[i] = 255 - s[i]; d[i + 1] = 255 - s[i + 1]; d[i + 2] = 255 - s[i + 2]; d[i + 3] = s[i + 3];
    });
  }
  function gdConvolveCanvas(src, kernel, divisor, offset) {
    var w = src.width, h = src.height, s = src.getContext('2d').getImageData(0, 0, w, h).data;
    var out = makeCanvas(w, h), oc = out.getContext('2d'), img = oc.createImageData(w, h), d = img.data;
    var div = divisor || 1, off = offset || 0;
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var r = 0, g = 0, b = 0;
        for (var ky = 0; ky < 3; ky++) {
          var yy = clamp(y - 1 + ky, 0, h - 1);
          for (var kx = 0; kx < 3; kx++) {
            var kv = kernel[ky * 3 + kx]; if (!kv) continue;
            var xx = clamp(x - 1 + kx, 0, w - 1), j = (yy * w + xx) * 4;
            r += s[j] * kv; g += s[j + 1] * kv; b += s[j + 2] * kv;
          }
        }
        var idx = (y * w + x) * 4;
        d[idx] = gdByte(r / div + off); d[idx + 1] = gdByte(g / div + off); d[idx + 2] = gdByte(b / div + off); d[idx + 3] = s[idx + 3];
      }
    }
    oc.putImageData(img, 0, 0);
    return out;
  }
  // libgd IMG_FILTER_GAUSSIAN_BLUR：3x3 核 [1,2,1;2,4,2;1,2,1]/16，重复 $passes 次
  function gdGaussianBlurCanvas(src, passes) {
    passes = Math.max(0, Math.round(num(passes, 0)));
    if (!passes) return cloneCanvas(src);
    var w = src.width, h = src.height, s = src.getContext('2d').getImageData(0, 0, w, h).data;
    var cur = new Uint8Array(w * h * 3);
    for (var i = 0, p = 0; i < w * h; i++, p += 3) { cur[p] = s[i * 4]; cur[p + 1] = s[i * 4 + 1]; cur[p + 2] = s[i * 4 + 2]; }
    var tmp = new Uint16Array(w * h * 3);
    for (var pass = 0; pass < passes; pass++) {
      for (var y = 0; y < h; y++) {
        for (var x = 0; x < w; x++) {
          var xm = x > 0 ? x - 1 : 0, xp = x < w - 1 ? x + 1 : w - 1;
          var a = (y * w + xm) * 3, b0 = (y * w + x) * 3, c = (y * w + xp) * 3, o = (y * w + x) * 3;
          tmp[o] = cur[a] + 2 * cur[b0] + cur[c];
          tmp[o + 1] = cur[a + 1] + 2 * cur[b0 + 1] + cur[c + 1];
          tmp[o + 2] = cur[a + 2] + 2 * cur[b0 + 2] + cur[c + 2];
        }
      }
      var next = new Uint8Array(w * h * 3);
      for (var yy = 0; yy < h; yy++) {
        var ym = (yy > 0 ? yy - 1 : 0) * w, y0 = yy * w, yp = (yy < h - 1 ? yy + 1 : h - 1) * w;
        for (var xx = 0; xx < w; xx++) {
          var t0 = (ym + xx) * 3, t1 = (y0 + xx) * 3, t2 = (yp + xx) * 3, oo = (y0 + xx) * 3;
          next[oo] = gdByte((tmp[t0] + 2 * tmp[t1] + tmp[t2]) / 16);
          next[oo + 1] = gdByte((tmp[t0 + 1] + 2 * tmp[t1 + 1] + tmp[t2 + 1]) / 16);
          next[oo + 2] = gdByte((tmp[t0 + 2] + 2 * tmp[t1 + 2] + tmp[t2 + 2]) / 16);
        }
      }
      cur = next;
    }
    var out = makeCanvas(w, h), oc = out.getContext('2d'), img = oc.createImageData(w, h), d = img.data;
    for (var n = 0, q = 0; n < w * h; n++, q += 3) { d[n * 4] = cur[q]; d[n * 4 + 1] = cur[q + 1]; d[n * 4 + 2] = cur[q + 2]; d[n * 4 + 3] = s[n * 4 + 3]; }
    oc.putImageData(img, 0, 0);
    return out;
  }
  // libgd IMG_FILTER_PIXELATE（平均模式）：块内取平均并铺满整块
  function gdPixelateAverageCanvas(src, block) {
    block = Math.max(1, Math.round(num(block, 1)));
    var w = src.width, h = src.height, s = src.getContext('2d').getImageData(0, 0, w, h).data;
    var out = makeCanvas(w, h), oc = out.getContext('2d'), img = oc.createImageData(w, h), d = img.data;
    for (var by = 0; by < h; by += block) {
      for (var bx = 0; bx < w; bx += block) {
        var sr = 0, sg = 0, sb = 0, sa = 0, n = 0;
        var yEnd = Math.min(by + block, h), xEnd = Math.min(bx + block, w);
        for (var y = by; y < yEnd; y++) for (var x = bx; x < xEnd; x++) {
          var i = (y * w + x) * 4; sr += s[i]; sg += s[i + 1]; sb += s[i + 2]; sa += s[i + 3]; n++;
        }
        var ar = Math.floor(sr / n), ag = Math.floor(sg / n), ab = Math.floor(sb / n), aa = Math.floor(sa / n);
        for (var yy = by; yy < yEnd; yy++) for (var xx = bx; xx < xEnd; xx++) {
          var j = (yy * w + xx) * 4; d[j] = ar; d[j + 1] = ag; d[j + 2] = ab; d[j + 3] = aa;
        }
      }
    }
    oc.putImageData(img, 0, 0);
    return out;
  }
  function gdPixelateRegion(ctx, sx, sy, sw, sh, block) {
    if (sw <= 0 || sh <= 0) return;
    var tmp = makeCanvas(sw, sh), tx = tmp.getContext('2d');
    tx.drawImage(ctx.canvas, sx, sy, sw, sh, 0, 0, sw, sh);
    var out = gdPixelateAverageCanvas(tmp, block);
    ctx.drawImage(out, sx, sy);
  }
  // 旧站 tb_line_art：灰度 → 拉普拉斯卷积 → 反相 → 调色板把中间灰拉成干净黑白线稿
  function gdLineArtCanvas(src, whitePaper) {
    var flat = flattenWhite(src), w = flat.width, h = flat.height, s = flat.getContext('2d').getImageData(0, 0, w, h).data;
    var gray = new Uint8Array(w * h);
    for (var i = 0, p = 0; i < w * h; i++, p += 4) gray[i] = gdGrayPixel(s[p], s[p + 1], s[p + 2]);
    var out = makeCanvas(w, h), oc = out.getContext('2d'), img = oc.createImageData(w, h), d = img.data;
    for (var y = 0; y < h; y++) {
      var ym = (y > 0 ? y - 1 : 0) * w, y0 = y * w, yp = (y < h - 1 ? y + 1 : h - 1) * w;
      for (var x = 0; x < w; x++) {
        var xm = x > 0 ? x - 1 : 0, xp = x < w - 1 ? x + 1 : w - 1;
        var conv = gdByte(gray[ym + x] + gray[yp + x] + gray[y0 + xm] + gray[y0 + xp] - 4 * gray[y0 + x]);
        var v = whitePaper ? 255 - conv : conv, nv;
        if (whitePaper) nv = v >= 232 ? 255 : v <= 170 ? 0 : Math.round((v - 170) * 255 / 62);
        else nv = v <= 20 ? 0 : v >= 90 ? 255 : Math.round((v - 20) * 255 / 70);
        nv = clamp(nv, 0, 255);
        var idx = (y0 + x) * 4; d[idx] = d[idx + 1] = d[idx + 2] = nv; d[idx + 3] = 255;
      }
    }
    oc.putImageData(img, 0, 0);
    return out;
  }
  function gdBlendCanvas(dst, src, pct) {
    var w = dst.width, h = dst.height, ds = dst.getContext('2d').getImageData(0, 0, w, h).data, ss = src.getContext('2d').getImageData(0, 0, w, h).data;
    var out = makeCanvas(w, h), oc = out.getContext('2d'), img = oc.createImageData(w, h), d = img.data;
    for (var i = 0; i < ds.length; i += 4) {
      d[i] = Math.round((ds[i] * (100 - pct) + ss[i] * pct) / 100);
      d[i + 1] = Math.round((ds[i + 1] * (100 - pct) + ss[i + 1] * pct) / 100);
      d[i + 2] = Math.round((ds[i + 2] * (100 - pct) + ss[i + 2] * pct) / 100);
      d[i + 3] = 255;
    }
    oc.putImageData(img, 0, 0);
    return out;
  }
  // 旧站 tb_op_sketch
  function gdSketchCanvas(src, p) {
    var soften = clamp(Math.round(num(p.soften, 2)), 1, 3);
    var lines = gdLineArtCanvas(src, true);
    for (var i = 1; i < soften; i++) lines = gdGaussianBlurCanvas(lines, 1);
    var paper = flattenWhite(src), keep = !!p.keep_color;
    if (keep) {
      paper = gdBrightnessCanvas(paper, 50);
    } else {
      paper = gdGrayCanvas(paper);
      paper = gdBrightnessCanvas(paper, 40);
    }
    paper = gdGaussianBlurCanvas(paper, 1);
    return gdBlendCanvas(paper, lines, keep ? 82 : 88);
  }
  // 旧站 tb_op_aged：灰度 + GD COLORIZE，整幅画面统一染上年份色
  function gdAgedCanvas(src, p) {
    var base = p.tone === 'green' ? [46, 82, 52] : p.tone === 'blue' ? [44, 68, 108] : [96, 58, 28];
    var k = clamp(Math.round(num(p.strength, 55)), 10, 100) / 100;
    var c = gdGrayCanvas(src);
    return gdColorizeCanvas(c, Math.round(base[0] * k), Math.round(base[1] * k), Math.round(base[2] * k));
  }
  var BAYER4 = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
  // 旧站 tb_op_dither：4×4 Bayer 有序抖动，逐通道量化；levels 2/4/8/16
  function gdDitherCanvas(src, levels) {
    levels = Math.max(2, Math.round(num(levels, 4)));
    var c = cloneCanvas(src), x = c.getContext('2d'), img = x.getImageData(0, 0, c.width, c.height), d = img.data;
    var step = 255 / (levels - 1), w = c.width, h = c.height;
    for (var y = 0; y < h; y++) {
      var row = BAYER4[y % 4];
      for (var xx = 0; xx < w; xx++) {
        var off = (row[xx % 4] / 15 - 0.5) * step, idx = (y * w + xx) * 4;
        for (var ch = 0; ch < 3; ch++) {
          var r = d[idx + ch] + off;
          d[idx + ch] = clamp(Math.round(Math.round(r / step) * step), 0, 255);
        }
        d[idx + 3] = 255;
      }
    }
    x.putImageData(img, 0, 0);
    return c;
  }
  // 旧站 tb_op_noise：黑白噪点是随机灰度（0~255），不是纯黑/纯白；最多撒 150 万个
  function gdNoiseCanvas(src, strength, colorful, rng) {
    var c = cloneCanvas(src), x = c.getContext('2d'), img = x.getImageData(0, 0, c.width, c.height), d = img.data;
    var w = c.width, h = c.height, total = w * h;
    var count = Math.round(total * clamp(num(strength, 20), 1, 200) / 10000);
    if (count > 1500000) count = 1500000;
    var rnd = rng || Math.random;
    for (var i = 0; i < count; i++) {
      var x0 = Math.floor(rnd() * w), y0 = Math.floor(rnd() * h), idx = (y0 * w + x0) * 4;
      if (colorful) { d[idx] = Math.floor(rnd() * 256); d[idx + 1] = Math.floor(rnd() * 256); d[idx + 2] = Math.floor(rnd() * 256); }
      else { var v = Math.floor(rnd() * 256); d[idx] = d[idx + 1] = d[idx + 2] = v; }
      d[idx + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    return c;
  }
  // 旧站 tb_op_adjust 的完整顺序：亮度 → 对比度 → 灰度 → 复古 → 反色 → 锐化 → 高斯模糊 → 马赛克
  function gdAdjustCanvas(src, p, blockScale) {
    var c = cloneCanvas(src);
    var br = Math.round(num(p.brightness, 0));
    if (br) c = gdBrightnessCanvas(c, Math.round(br * 1.5));
    var co = Math.round(num(p.contrast, 0));
    if (co) c = gdContrastCanvas(c, -Math.round(co * 1.2));
    if (p.grayscale) c = gdGrayCanvas(c);
    if (p.sepia) { c = gdGrayCanvas(c); c = gdColorizeCanvas(c, 70, 42, 12); }
    if (p.invert) c = gdNegateCanvas(c);
    if (p.sharpen) c = gdConvolveCanvas(c, [0, -1, 0, -1, 5, -1, 0, -1, 0], 1, 0);
    var bl = clamp(Math.round(num(p.blur, 0)), 0, 5);
    if (bl) c = gdGaussianBlurCanvas(c, bl);
    var mo = Math.round(num(p.mosaic, 0));
    if (mo > 0) c = gdPixelateAverageCanvas(c, Math.max(1, Math.round(mo * (blockScale || 1))));
    return c;
  }
  function mergeLayout(imgs, p) {
    var dir = p.direction === 'h' ? 'h' : 'v', gap = clamp(Math.round(num(p.gap, 8)), 0, 200), bg = p.bg || '#FFFFFF';
    var items = [], W, H;
    if (dir === 'h') {
      // 横向：统一高度 = 最高的那张，其余等比缩放（与旧站一致；忽略统一宽度）
      var targetH = 0;
      imgs.forEach(function (f) { targetH = Math.max(targetH, f.height); });
      var totalW = 0;
      items = imgs.map(function (f) { var nw = Math.max(1, Math.round(f.width * (targetH / Math.max(1, f.height)))); totalW += nw; return { f: f, w: nw, h: targetH }; });
      W = totalW + gap * Math.max(0, imgs.length - 1); H = targetH;
    } else {
      // 纵向：统一宽度（0 = 最宽那张），每张都缩放到统一宽度
      var targetW = Math.round(num(p.width, 0));
      if (targetW <= 0) { targetW = 0; imgs.forEach(function (f) { targetW = Math.max(targetW, f.width); }); }
      var totalH = 0;
      items = imgs.map(function (f) { var nh = Math.max(1, Math.round(f.height * (targetW / Math.max(1, f.width)))); totalH += nh; return { f: f, w: targetW, h: nh }; });
      W = targetW; H = totalH + gap * Math.max(0, imgs.length - 1);
    }
    return { dir: dir, gap: gap, bg: bg, W: W, H: H, items: items };
  }
  // 旧站 tb_resample 的分级缩小，避免一次性大比例缩小产生锯齿
  function resizeCanvasStepwise(src, sw, sh, dw, dh) {
    var cw = Math.max(1, Math.round(sw)), ch = Math.max(1, Math.round(sh)), cur = src;
    dw = Math.max(1, Math.round(dw)); dh = Math.max(1, Math.round(dh));
    while (dw < cw * 0.5 && dh < ch * 0.5 && cw > 2 && ch > 2) {
      var nw = Math.max(dw, Math.floor(cw / 2)), nh = Math.max(dh, Math.floor(ch / 2));
      if (nw >= cw || nh >= ch) break;
      var step = makeCanvas(nw, nh), sx = step.getContext('2d'); sx.imageSmoothingQuality = 'high';
      sx.drawImage(cur, 0, 0, cw, ch, 0, 0, nw, nh);
      cur = step; cw = nw; ch = nh;
    }
    var out = makeCanvas(dw, dh), ox = out.getContext('2d'); ox.imageSmoothingQuality = 'high';
    ox.drawImage(cur, 0, 0, cw, ch, 0, 0, dw, dh);
    return out;
  }
  function computeResizeDims(w, h, p) {
    var nw = w, nh = h, up = !!p.upscale;
    if (p.mode === 'percent') {
      var f = clamp(num(p.percent, 50), 1, 400) / 100;
      nw = Math.max(1, Math.round(w * f)); nh = Math.max(1, Math.round(h * f));
    } else if (p.mode === 'longest') {
      var L = clamp(num(p.longest, 1600), 16, 20000), ff = L / Math.max(1, Math.max(w, h));
      nw = Math.max(1, Math.round(w * ff)); nh = Math.max(1, Math.round(h * ff));
    } else {
      var pw = Math.max(0, Math.round(num(p.width, 0))), ph = Math.max(0, Math.round(num(p.height, 0)));
      if (pw > 0 && ph > 0) {
        // 两个都填 = 限制在框内，等比缩放，绝不拉变形（与旧站一致）
        var fit = Math.min(pw / Math.max(1, w), ph / Math.max(1, h));
        nw = Math.max(1, Math.round(w * fit)); nh = Math.max(1, Math.round(h * fit));
      } else if (pw > 0) { nw = pw; nh = Math.max(1, Math.round(h * pw / Math.max(1, w))); }
      else if (ph > 0) { nh = ph; nw = Math.max(1, Math.round(w * ph / Math.max(1, h))); }
    }
    if (!up && nw > w && nh > h) { nw = w; nh = h; }
    return { w: Math.max(1, nw), h: Math.max(1, nh) };
  }
  // 旧站 tb_mask_round：radius=0 是按整幅宽高切内切椭圆（不裁掉左右/上下），半径>0 逐行精确圆弧
  function gdRoundCanvas(src, radius, transparent, bg) {
    var w = src.width, h = src.height, out = makeCanvas(w, h), ctx = out.getContext('2d');
    if (!transparent) { ctx.fillStyle = bg || '#FFFFFF'; ctx.fillRect(0, 0, w, h); }
    var layer = cloneCanvas(src), lx = layer.getContext('2d'), img = lx.getImageData(0, 0, w, h), d = img.data;
    radius = Math.round(num(radius, 0));
    if (radius <= 0) {
      var cx = w / 2, cy = h / 2, rx = w / 2, ry = h / 2;
      for (var y = 0; y < h; y++) {
        var dy = (y + 0.5 - cy) / Math.max(0.0001, ry);
        var left = 0, right = w;
        if (Math.abs(dy) >= 1) { left = w; right = 0; }
        else { var half = rx * Math.sqrt(1 - dy * dy); left = Math.floor(cx - half); right = Math.ceil(cx + half); }
        for (var x = 0; x < w; x++) if (x < left || x >= right) d[(y * w + x) * 4 + 3] = 0;
      }
    } else {
      var r = Math.min(radius, Math.floor(w / 2), Math.floor(h / 2));
      for (var yy = 0; yy < h; yy++) {
        var inset = 0;
        if (yy < r) { var d1 = r - (yy + 0.5); inset = r - Math.sqrt(Math.max(0, r * r - d1 * d1)); }
        else if (yy >= h - r) { var d2 = r - (h - yy - 0.5); inset = r - Math.sqrt(Math.max(0, r * r - d2 * d2)); }
        var l = Math.floor(inset), rr = w - l;
        if (l > 0) for (var x1 = 0; x1 < l; x1++) d[(yy * w + x1) * 4 + 3] = 0;
        if (rr < w) for (var x2 = rr; x2 < w; x2++) d[(yy * w + x2) * 4 + 3] = 0;
      }
    }
    lx.putImageData(img, 0, 0);
    ctx.drawImage(layer, 0, 0);
    return out;
  }
  var WM_FONT_STACK = '"Noto Sans SC", "Microsoft YaHei", "PingFang SC", system-ui, -apple-system, sans-serif';
  function wmFont(size) { return '400 ' + size + 'px ' + WM_FONT_STACK; }
  function wmTextMetrics(text, size) {
    if (!wmTextMetrics._mc) wmTextMetrics._mc = makeCanvas(8, 8);
    var mx = wmTextMetrics._mc.getContext('2d');
    mx.font = wmFont(size);
    var lines = String(text == null ? '' : text).split(/\r\n|\r|\n/);
    if (!lines.length) lines = [''];
    var tw = 0;
    lines.forEach(function (ln) { tw = Math.max(tw, mx.measureText(ln).width); });
    var lh = Math.round(size * 1.35), th = lh * Math.max(1, lines.length) - Math.round(size * 0.35);
    return { lines: lines, tw: tw, th: th, lh: lh };
  }

  // ---------------- 条码编码（移植自旧站 tb_bc_*） ----------------
  var BC128 = ['212222','222122','222221','121223','121322','131222','122213','122312','132212','221213','221312','231212','112232','122132','122231','113222','123122','123221','223211','221132','221231','213212','223112','312131','311222','321122','321221','312212','322112','322211','212123','212321','232121','111323','131123','131321','112313','132113','132311','211313','231113','231311','112133','112331','132131','113123','113321','133121','313121','211331','231131','213113','213311','213131','311123','311321','331121','312113','312311','332111','314111','221411','431111','111224','111422','121124','121421','141122','141221','112214','112412','122114','122411','142112','142211','241211','221114','413111','241112','134111','111242','121142','121241','114212','124112','124211','411212','421112','421211','212141','214121','412121','111143','111341','131141','114113','114311','411113','411311','113141','114131','311141','411131','211412','211214','211232'];
  var EAN_L = ['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
  var EAN_G = ['0100111','0110011','0011011','0100001','0011101','0111001','0000101','0010001','0001001','0010111'];
  var EAN_R = ['1110010','1100110','1101100','1000010','1011100','1001110','1010000','1000100','1001000','1110100'];
  var EAN_PAR = ['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];
  var C39 = { '0':'000110100','1':'100100001','2':'001100001','3':'101100000','4':'000110001','5':'100110000','6':'001110000','7':'000100101','8':'100100100','9':'001100100','A':'100001001','B':'001001001','C':'101001000','D':'000011001','E':'100011000','F':'001011000','G':'000001101','H':'100001100','I':'001001100','J':'000011100','K':'100000011','L':'001000011','M':'101000010','N':'000010011','O':'100010010','P':'001010010','Q':'000000111','R':'100000110','S':'001000110','T':'000010110','U':'110000001','V':'011000001','W':'111000000','X':'010010001','Y':'110010000','Z':'011010000','-':'010000101','.':'110000100',' ':'011000100','$':'010101000','/':'010100010','+':'010001010','%':'000101010','*':'010010100' };
  function bcWidths(s) { var out = ''; for (var i = 0; i < s.length; i++) out += (i % 2 === 0 ? '1' : '0').repeat(Number(s[i])); return out; }
  function bcCheck(digits) { var sum = 0, w = 3; for (var i = digits.length - 1; i >= 0; i--) { sum += Number(digits[i]) * w; w = w === 3 ? 1 : 3; } return String((10 - sum % 10) % 10); }
  function bc128(data) {
    if (!data) return { err: '内容为空' };
    if (!/^[\x20-\x7E]+$/.test(data)) return { err: 'Code 128 只能放英文、数字和常见符号，不能放中文' };
    var vals = [104], sum = 104;
    for (var i = 0; i < data.length; i++) { var v = data.charCodeAt(i) - 32; vals.push(v); sum += v * (i + 1); }
    vals.push(sum % 103); vals.push(106);
    var bin = '';
    vals.forEach(function (v) { bin += bcWidths(v === 106 ? '2331112' : BC128[v]); });
    return { bin: bin, text: data };
  }
  function bcEan(raw, kind, auto) {
    var data = raw.replace(/[^0-9]/g, '');
    if (kind === 'ean13' || kind === 'upca') {
      var need = kind === 'ean13' ? 12 : 11, full = need + 1;
      if (data.length === need) { if (!auto) return { err: kind === 'ean13' ? '位数不够：EAN-13 要 12 或 13 位数字' : '位数不够：UPC-A 要 11 或 12 位数字' }; data += bcCheck(data); }
      else if (data.length === full) { var chk = bcCheck(data.slice(0, need)); if (data[need] !== chk) return { err: '校验位不对：按前 ' + need + ' 位算最后一位应该是 ' + chk }; }
      else return { err: '位数不对：现在 ' + data.length + ' 位，' + (kind === 'ean13' ? 'EAN-13 要 12 或 13 位' : 'UPC-A 要 11 或 12 位') };
    } else {
      if (data.length === 7) { if (!auto) return { err: '位数不够：EAN-8 要 7 或 8 位数字' }; data += bcCheck(data); }
      else if (data.length === 8) { var chk8 = bcCheck(data.slice(0, 7)); if (data[7] !== chk8) return { err: '校验位不对：按前 7 位算最后一位应该是 ' + chk8 }; }
      else return { err: '位数不对：现在 ' + data.length + ' 位，EAN-8 要 7 或 8 位' };
    }
    var text = data, bin = '';
    if (kind === 'ean8') {
      bin = '101';
      for (var i = 0; i < 4; i++) bin += EAN_L[Number(data[i])];
      bin += '01010';
      for (var j = 4; j < 8; j++) bin += EAN_R[Number(data[j])];
      bin += '101';
      return { bin: bin, text: text };
    }
    if (kind === 'upca') { data = '0' + data; text = data.slice(1); }
    var par = EAN_PAR[Number(data[0])];
    bin = '101';
    for (var a = 0; a < 6; a++) { var d = Number(data[a + 1]); bin += (par[a] === 'L' ? EAN_L : EAN_G)[d]; }
    bin += '01010';
    for (var b = 0; b < 6; b++) bin += EAN_R[Number(data[b + 7])];
    bin += '101';
    return { bin: bin, text: text };
  }
  function bc39(raw) {
    var data = raw.trim().toUpperCase();
    if (!data) return { err: '内容为空' };
    for (var i = 0; i < data.length; i++) if (!C39[data[i]]) return { err: 'Code 39 不支持字符「' + data[i] + '」，只能用 0-9 A-Z 和 - . 空格 $ / + %' };
    var seq = ('*' + data + '*').split(''), bin = '';
    seq.forEach(function (c, idx) {
      var pat = C39[c];
      for (var j = 0; j < 9; j++) { var w = pat[j] === '1' ? 3 : 1; bin += (j % 2 === 0 ? '1' : '0').repeat(w); }
      if (idx < seq.length - 1) bin += '0';
    });
    return { bin: bin, text: data };
  }
  function bcGeom(bin, text, p, ctx) {
    var barW = Math.max(1, Math.round(num(p.bar_width, 2)));
    var barH = Math.max(20, Math.round(num(p.bar_height, 120)));
    var margin = Math.max(2, Math.round(num(p.margin, 20)));
    var quiet = Math.max(margin, 10 * barW);
    var barsW = bin.length * barW;
    var show = !!p.show_text;
    var size = Math.max(8, Math.round(num(p.text_size, 20)));
    var tw = 0, th = 0;
    if (show) { ctx.font = size + 'px system-ui, -apple-system, "Segoe UI", sans-serif'; tw = Math.ceil(ctx.measureText(text).width); th = Math.ceil(size * 1.1); }
    var gap = show ? 6 : 0;
    var W = Math.max(barsW + 2 * quiet, tw + 2 * quiet);
    var H = show ? (quiet + barH + gap + th + quiet) : (quiet + barH + quiet);
    return { W: W, H: H, barW: barW, barH: barH, quiet: quiet, barsW: barsW, show: show, tw: tw, th: th, size: size, gap: gap };
  }
  function bcDraw(ctx, g, bin, text, ox, oy) {
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(ox, oy, g.W, g.H);
    ctx.fillStyle = '#000000';
    var x = ox + Math.round((g.W - g.barsW) / 2), top = oy + g.quiet;
    for (var i = 0; i < bin.length;) {
      var ch = bin[i], run = 1;
      while (i + run < bin.length && bin[i + run] === ch) run++;
      if (ch === '1') ctx.fillRect(x, top, run * g.barW, g.barH);
      x += run * g.barW; i += run;
    }
    if (g.show && g.tw > 0) {
      ctx.fillStyle = '#000000'; ctx.font = g.size + 'px system-ui, -apple-system, "Segoe UI", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      ctx.fillText(text, ox + g.W / 2, oy + g.quiet + g.barH + g.gap + g.th);
    }
  }

  // ---------------- ZIP（仅存储，无压缩）用于多文件打包下载 ----------------
  var CRC_TABLE = (function () { var t = []; for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; } return t; })();
  function crc32(u8) { var c = 0xFFFFFFFF; for (var i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function u16(n) { return [n & 255, (n >>> 8) & 255]; }
  function u32(n) { return [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]; }
  async function makeZip(files) {
    var parts = [], central = [], offset = 0;
    var d = new Date(), dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2), dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    for (var i = 0; i < files.length; i++) {
      var nameBytes = enc.encode(files[i].name);
      var data = new Uint8Array(await files[i].blob.arrayBuffer());
      var crc = crc32(data), size = data.length;
      var local = new Uint8Array([].concat(u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(dosTime), u16(dosDate), u32(crc), u32(size), u32(size), u16(nameBytes.length), u16(0)));
      parts.push(local, nameBytes, data);
      central.push(new Uint8Array([].concat(u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(dosTime), u16(dosDate), u32(crc), u32(size), u32(size), u16(nameBytes.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset))), nameBytes);
      offset += local.length + nameBytes.length + data.length;
    }
    var centralSize = 0; central.forEach(function (c) { centralSize += c.length; });
    var end = new Uint8Array([].concat(u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length), u32(centralSize), u32(offset), u16(0)));
    return new Blob(parts.concat(central, [end]), { type: 'application/zip' });
  }
  function makeIco(pngFiles) {
    var n = pngFiles.length, header = new Uint8Array(6 + 16 * n);
    header[0] = 0; header[1] = 0; header[2] = 1; header[3] = 0; header[4] = n & 255; header[5] = n >> 8;
    var offset = header.length, blobs = [];
    pngFiles.forEach(function (pf, i) {
      var sz = pf.bytes.length, p = 6 + i * 16;
      header[p] = pf.size >= 256 ? 0 : pf.size; header[p + 1] = pf.size >= 256 ? 0 : pf.size; header[p + 2] = 0; header[p + 3] = 0;
      header[p + 4] = 1; header[p + 5] = 0; header[p + 6] = 32; header[p + 7] = 0;
      header.set(u32(sz), p + 8); header.set(u32(offset), p + 12);
      offset += sz; blobs.push(pf.bytes);
    });
    return new Blob([header].concat(blobs), { type: 'image/x-icon' });
  }

  // ---------------- 各工具运行逻辑 ----------------
  var RUNNERS = {
    async compress(st, p) {
      var src = st.files[0], mime = src.file.type === 'image/webp' ? 'image/webp' : (src.file.type === 'image/png' ? 'image/png' : 'image/jpeg');
      if (mime === 'image/png') {
        var c0 = makeCanvas(src.width, src.height), x0 = c0.getContext('2d'); x0.drawImage(src.img, 0, 0);
        var lv = clamp(Math.round(num(p.png_level, 9)), 0, 9);
        return [{ name: baseName(src.name) + '-compressed.png', blob: await canvasToPngBlob(c0, lv), note: 'PNG 压缩级别 ' + lv }];
      }
      var c = makeCanvas(src.width, src.height), x = c.getContext('2d');
      if (mime === 'image/jpeg') fillBg(c, '#FFFFFF');
      x.drawImage(src.img, 0, 0);
      var q = clamp(num(p.quality, 82), 30, 100) / 100;
      return [{ name: baseName(src.name) + '-compressed.' + (mime === 'image/webp' ? 'webp' : 'jpg'), blob: await canvasToBlob(c, mime, q) }];
    },
    async resize(st, p) {
      var src = st.files[0], d = computeResizeDims(src.width, src.height, p), nw = d.w, nh = d.h;
      targetPixels(nw, nh);
      var c = resizeCanvasStepwise(src.img, src.width, src.height, nw, nh);
      var out = await encodeSourceCanvas(c, src.file, 92);
      return [{ name: baseName(src.name) + '-' + nw + 'x' + nh + '.' + out.ext, blob: out.blob }];
    },
    async crop(st, p) {
      var src = st.files[0], w = src.width, h = src.height, sx = 0, sy = 0, sw = w, sh = h;
      var ux = num(p.x, 0), uy = num(p.y, 0), uw = num(p.w, 0), uh = num(p.h, 0);
      var hasUserRegion = uw > 0 && uh > 0;
      if (p.ratio && p.ratio !== 'free' && !hasUserRegion) {
        var ratio = p.ratio.split(':').map(Number), r = ratio[0] / ratio[1], cw, ch;
        if (w / h > r) { ch = h; cw = Math.round(h * r); } else { cw = w; ch = Math.round(w / r); }
        sw = cw; sh = ch;
        if (p.anchor === 'left') { sx = 0; sy = (h - ch) / 2; }
        else if (p.anchor === 'right') { sx = w - cw; sy = (h - ch) / 2; }
        else if (p.anchor === 'top') { sx = (w - cw) / 2; sy = 0; }
        else if (p.anchor === 'bottom') { sx = (w - cw) / 2; sy = h - ch; }
        else { sx = (w - cw) / 2; sy = (h - ch) / 2; }
      } else {
        sx = clamp(ux, 0, w - 1); sy = clamp(uy, 0, h - 1);
        sw = uw > 0 ? Math.min(uw, w - sx) : w - sx;
        sh = uh > 0 ? Math.min(uh, h - sy) : h - sy;
      }
      sx = Math.round(sx); sy = Math.round(sy); sw = Math.max(1, Math.round(sw)); sh = Math.max(1, Math.round(sh));
      var c = makeCanvas(sw, sh), x = c.getContext('2d'); x.drawImage(src.img, sx, sy, sw, sh, 0, 0, sw, sh);
      var out = await encodeSourceCanvas(c, src.file, 92);
      return [{ name: baseName(src.name) + '-crop-' + sw + 'x' + sh + '.' + out.ext, blob: out.blob }];
    },
    async rotate(st, p) {
      var src = st.files[0], w = src.width, h = src.height, angle = Number(p.angle) || 0, flip = p.flip || 'none';
      var cw = angle === 90 || angle === 270 ? h : w, ch = angle === 90 || angle === 270 ? w : h;
      var c = makeCanvas(cw, ch), x = c.getContext('2d');
      x.translate(cw / 2, ch / 2);
      x.rotate(angle * Math.PI / 180);
      var fx = (flip === 'h' || flip === 'both') ? -1 : 1, fy = (flip === 'v' || flip === 'both') ? -1 : 1;
      x.scale(fx, fy);
      x.drawImage(src.img, -w / 2, -h / 2);
      var out = await encodeSourceCanvas(c, src.file, 92);
      return [{ name: baseName(src.name) + '-rotate.' + out.ext, blob: out.blob }];
    },
    async convert(st, p) {
      var src = st.files[0], fmt = p.format || 'jpg', mime = fmt === 'png' ? 'image/png' : fmt === 'webp' ? 'image/webp' : 'image/jpeg';
      var c = makeCanvas(src.width, src.height), x = c.getContext('2d');
      if (fmt === 'jpg') { x.fillStyle = p.bg || '#FFFFFF'; x.fillRect(0, 0, c.width, c.height); }
      x.drawImage(src.img, 0, 0);
      var q = clamp(num(p.quality, 85), 30, 100) / 100;
      return [{ name: baseName(src.name) + '.' + (fmt === 'jpg' ? 'jpg' : fmt), blob: await canvasToBlob(c, mime, q) }];
    },
    async exif(st, p) {
      var src = st.files[0], c = makeCanvas(src.width, src.height), x = c.getContext('2d');
      var isPng = src.file.type === 'image/png', isWebp = src.file.type === 'image/webp';
      if (!isPng && !isWebp) { x.fillStyle = '#FFFFFF'; x.fillRect(0, 0, c.width, c.height); }
      x.drawImage(src.img, 0, 0);
      var mime = isPng ? 'image/png' : isWebp ? 'image/webp' : 'image/jpeg';
      var q = clamp(num(p.quality, 92), 30, 100) / 100;
      return [{ name: baseName(src.name) + '-clean.' + MIME_EXT[mime], blob: await canvasToBlob(c, mime, q), note: '已移除 EXIF 元数据（相机、GPS、时间等）' }];
    },
    async watermark(st, p) {
      var src = st.files[0], w = src.width, h = src.height;
      var c = makeCanvas(w, h), x = c.getContext('2d'); x.drawImage(src.img, 0, 0);
      var m = watermarkMetrics(w, h, p, st);
      if (!m) throw new Error(p.type === 'image' ? '请先选择一张水印图片（PNG）' : '水印文字不能为空');
      if (m.type === 'image') {
        x.save();
        x.globalAlpha = clamp(num(p.wm_opacity, 85), 5, 100) / 100;
        x.drawImage(m.wmImg, m.dx, m.dy, m.tw, m.th);
        x.restore();
      } else {
        x.save();
        x.globalAlpha = clamp(num(p.opacity, 65), 5, 100) / 100;
        x.fillStyle = p.color || '#FFFFFF';
        x.font = wmFont(m.size); x.textAlign = 'left'; x.textBaseline = 'top';
        for (var i = 0; i < m.lines.length; i++) {
          var lw = x.measureText(m.lines[i]).width;
          x.fillText(m.lines[i], Math.round(m.dx + (m.tw - lw) / 2), m.dy + m.lh * i);
        }
        x.restore();
      }
      var out = await encodeSourceCanvas(c, src.file, 90);
      return [{ name: baseName(src.name) + '-watermark.' + out.ext, blob: out.blob }];
    },
    async round(st, p) {
      var src = st.files[0], w = src.width, h = src.height, radius = num(p.radius, 24);
      var transparent = p.bgmode !== 'color';
      var base = makeCanvas(w, h), bx = base.getContext('2d'); bx.drawImage(src.img, 0, 0);
      var outC = gdRoundCanvas(base, radius, transparent, p.bg || '#FFFFFF');
      if (transparent) return [{ name: baseName(src.name) + (radius <= 0 ? '-circle.png' : '-round.png'), blob: await canvasToBlob(outC, 'image/png') }];
      return [{ name: baseName(src.name) + '-round.jpg', blob: await canvasToBlob(outC, 'image/jpeg', 0.92) }];
    },
    async adjust(st, p) {
      var src = st.files[0];
      var c = makeCanvas(src.width, src.height), x = c.getContext('2d'); x.drawImage(src.img, 0, 0);
      c = gdAdjustCanvas(c, p, 1);
      var out = await encodeSourceCanvas(c, src.file, 92);
      return [{ name: baseName(src.name) + '-adjusted.' + out.ext, blob: out.blob }];
    },
    async border(st, p) {
      var src = st.files[0], w = src.width, h = src.height, bw = clamp(Math.round(num(p.width, 20)), 1, 2000), color = p.color || '#FFFFFF';
      var c;
      if (p.mode === 'in') {
        c = makeCanvas(w, h); var x = c.getContext('2d'); x.drawImage(src.img, 0, 0);
        var r = Math.min(bw, Math.floor(Math.min(w, h) / 2));
        x.fillStyle = color;
        if (r > 0) { x.fillRect(0, 0, w, r); x.fillRect(0, h - r, w, r); x.fillRect(0, 0, r, h); x.fillRect(w - r, 0, r, h); }
      } else {
        targetPixels(w + bw * 2, h + bw * 2);
        c = makeCanvas(w + bw * 2, h + bw * 2); var x2 = fillBg(c, color); x2.drawImage(src.img, bw, bw);
      }
      var out = await encodeSourceCanvas(c, src.file, 92);
      return [{ name: baseName(src.name) + '-border.' + out.ext, blob: out.blob }];
    },
    async bgfill(st, p) {
      var src = st.files[0], c = makeCanvas(src.width, src.height), x = fillBg(c, p.bg || '#FFFFFF'); x.drawImage(src.img, 0, 0);
      var jpg = p.format !== 'png';
      return [{ name: baseName(src.name) + (jpg ? '-bg.jpg' : '-bg.png'), blob: await canvasToBlob(c, jpg ? 'image/jpeg' : 'image/png', clamp(num(p.quality, 92), 50, 100) / 100) }];
    },
    async mosaic(st, p) {
      var src = st.files[0], c = makeCanvas(src.width, src.height), x = c.getContext('2d'); x.drawImage(src.img, 0, 0);
      var rx = 0, ry = 0, rw = c.width, rh = c.height;
      if (p.area !== 'all') {
        rx = clamp(Math.round(num(p.x, 0)), 0, c.width - 1); ry = clamp(Math.round(num(p.y, 0)), 0, c.height - 1);
        rw = num(p.w, 0) > 0 ? Math.min(Math.round(num(p.w, 0)), c.width - rx) : c.width - rx;
        rh = num(p.h, 0) > 0 ? Math.min(Math.round(num(p.h, 0)), c.height - ry) : c.height - ry;
      }
      rw = Math.max(0, rw); rh = Math.max(0, rh);
      var block = clamp(Math.round(num(p.block, 14)), 2, 200);
      if (rw > 0 && rh > 0) {
        if (p.mode === 'blur') {
          var passes = Math.max(1, Math.round(block / 8));
          if (p.area === 'all') c = gdGaussianBlurCanvas(c, passes);
          else {
            var tmp = makeCanvas(rw, rh), tx = tmp.getContext('2d'); tx.drawImage(c, rx, ry, rw, rh, 0, 0, rw, rh);
            var blurred = gdGaussianBlurCanvas(tmp, passes);
            x.drawImage(blurred, rx, ry);
          }
        } else if (p.area === 'all') c = gdPixelateAverageCanvas(c, block);
        else gdPixelateRegion(x, rx, ry, rw, rh, block);
      }
      var out = await encodeSourceCanvas(c, src.file, 92);
      return [{ name: baseName(src.name) + '-mosaic.' + out.ext, blob: out.blob }];
    },
    async merge(st, p) {
      if (st.files.length < 2) throw new Error('拼图至少需要选择 2 张图片');
      var lo = mergeLayout(st.files, p), W = lo.W, H = lo.H;
      targetPixels(W, H);
      var c = makeCanvas(W, H), x = fillBg(c, lo.bg); x.imageSmoothingQuality = 'high';
      var pos = 0;
      lo.items.forEach(function (it) {
        if (lo.dir === 'v') { x.drawImage(it.f.img, 0, pos, it.w, it.h); pos += it.h + lo.gap; }
        else { x.drawImage(it.f.img, pos, 0, it.w, it.h); pos += it.w + lo.gap; }
      });
      return [{ name: 'merged-' + W + 'x' + H + '.jpg', blob: await canvasToBlob(c, 'image/jpeg', 0.90) }];
    },
    async split(st, p) {
      var src = st.files[0], rows = clamp(Math.round(num(p.rows, 3)), 1, 12), cols = clamp(Math.round(num(p.cols, 3)), 1, 12);
      if (rows * cols > 144) throw new Error('切块数量太多');
      if (src.width < cols || src.height < rows) throw new Error('图片只有 ' + src.width + '×' + src.height + '，切不成 ' + rows + ' 行 ' + cols + ' 列');
      var out = [], base = baseName(src.name), cw = Math.floor(src.width / cols), ch = Math.floor(src.height / rows);
      for (var r = 0; r < rows; r++) {
        for (var col = 0; col < cols; col++) {
          var x0 = col * cw, y0 = r * ch;
          var tw = col === cols - 1 ? src.width - x0 : cw, th = r === rows - 1 ? src.height - y0 : ch;
          var c = makeCanvas(tw, th), x = c.getContext('2d');
          x.drawImage(src.img, x0, y0, tw, th, 0, 0, tw, th);
          var enc = await encodeSourceCanvas(c, src.file, 92);
          out.push({ name: base + '-r' + (r + 1) + 'c' + (col + 1) + '.' + enc.ext, blob: enc.blob });
        }
      }
      return out;
    },
    async emboss(st, p) {
      var src = st.files[0], c = makeCanvas(src.width, src.height), x = c.getContext('2d'); x.drawImage(src.img, 0, 0);
      // 旧站 GD IMG_FILTER_EMBOSS：{{1.5,0,0},{0,0,0},{0,0,-1.5}}，divisor=1，offset=127
      var out = gdConvolveCanvas(c, [1.5, 0, 0, 0, 0, 0, 0, 0, -1.5], 1, 127);
      if (p.gray) out = gdGrayCanvas(out);
      if (p.invert) out = gdNegateCanvas(out);
      var flat = flattenWhite(out);
      return [{ name: baseName(src.name) + '-emboss.jpg', blob: await canvasToBlob(flat, 'image/jpeg', 0.92) }];
    },
    async edge(st, p) {
      var src = st.files[0], w = src.width, h = src.height;
      var c = makeCanvas(w, h), x = c.getContext('2d'); x.drawImage(src.img, 0, 0);
      var out = gdLineArtCanvas(c, p.look !== 'dark');
      return [{ name: baseName(src.name) + '-edge.png', blob: await canvasToBlob(out, 'image/png') }];
    },
    async sketch(st, p) {
      var src = st.files[0];
      var c = makeCanvas(src.width, src.height), x = c.getContext('2d'); x.drawImage(src.img, 0, 0);
      var out = gdSketchCanvas(c, p), flat = flattenWhite(out);
      return [{ name: baseName(src.name) + (p.keep_color ? '-sketch-color.jpg' : '-sketch.jpg'), blob: await canvasToBlob(flat, 'image/jpeg', 0.92) }];
    },
    async duotone(st, p) {
      var src = st.files[0], dark = hexToRgb(p.dark || '#1B3A5C'), light = hexToRgb(p.light || '#F4C95D');
      var c = makeCanvas(src.width, src.height), x = c.getContext('2d'); x.drawImage(src.img, 0, 0);
      var out = mapPixels(c, function (px) {
        var l = gdGrayPixel(px.r, px.g, px.b) / 255;
        px.r = phpRound(dark[0] + (light[0] - dark[0]) * l); px.g = phpRound(dark[1] + (light[1] - dark[1]) * l); px.b = phpRound(dark[2] + (light[2] - dark[2]) * l); px.a = 255;
      });
      return [{ name: baseName(src.name) + '-duotone.png', blob: await canvasToBlob(out, 'image/png') }];
    },
    async woodcut(st, p) {
      var src = st.files[0], th = clamp(num(p.threshold, 50), 5, 95) * 2.55, inv = !!p.invert;
      var c = makeCanvas(src.width, src.height), x = c.getContext('2d'); x.drawImage(src.img, 0, 0);
      var out = mapPixels(c, function (px) {
        var l = gdGrayPixel(px.r, px.g, px.b);
        var black = l < th; if (inv) black = !black;
        if (black) { px.r = 20; px.g = 20; px.b = 20; } else { px.r = 245; px.g = 245; px.b = 242; }
        px.a = 255;
      });
      return [{ name: baseName(src.name) + '-woodcut.png', blob: await canvasToBlob(out, 'image/png') }];
    },
    async aged(st, p) {
      var src = st.files[0];
      var c = makeCanvas(src.width, src.height), x = c.getContext('2d'); x.drawImage(src.img, 0, 0);
      var out = gdAgedCanvas(c, p), flat = flattenWhite(out);
      return [{ name: baseName(src.name) + '-aged.jpg', blob: await canvasToBlob(flat, 'image/jpeg', 0.90) }];
    },
    async dither(st, p) {
      var src = st.files[0], levels = clamp(Math.round(num(p.levels, 4)), 2, 16), maxpx = clamp(Math.round(num(p.maxpx, 1400)), 200, 2400);
      var sc = Math.min(1, maxpx / Math.max(src.width, src.height));
      var w = Math.max(1, Math.round(src.width * sc)), h = Math.max(1, Math.round(src.height * sc));
      var base = makeCanvas(src.width, src.height), bx = base.getContext('2d'); bx.drawImage(src.img, 0, 0);
      var flat = flattenWhite(base);
      var c = sc < 0.9999 ? resizeCanvasStepwise(flat, src.width, src.height, w, h) : flat;
      var out = gdDitherCanvas(c, levels);
      return [{ name: baseName(src.name) + '-dither-' + levels + '.png', blob: await canvasToBlob(out, 'image/png'), note: '输出尺寸 ' + w + '×' + h }];
    },
    async noise(st, p) {
      var src = st.files[0], c = makeCanvas(src.width, src.height), x = c.getContext('2d'); x.drawImage(src.img, 0, 0);
      var out = gdNoiseCanvas(c, p.strength, !!p.colorful);
      var enc = await encodeSourceCanvas(out, src.file, 90);
      var count = Math.min(1500000, Math.round(src.width * src.height * clamp(num(p.strength, 20), 1, 200) / 10000));
      return [{ name: baseName(src.name) + '-noise.' + enc.ext, blob: enc.blob, note: '共撒入约 ' + count + ' 个噪点' }];
    },
    async solidbg(st, p) {
      var w = clamp(Math.round(num(p.width, 1200)), 1, 8000), h = clamp(Math.round(num(p.height, 800)), 1, 8000);
      targetPixels(w, h);
      var c = makeCanvas(w, h), x = c.getContext('2d');
      if (p.mode === 'solid') { x.fillStyle = p.color1 || '#F2F5F9'; x.fillRect(0, 0, w, h); }
      else {
        var g = p.mode === 'gradient_h' ? x.createLinearGradient(0, 0, w, 0) : x.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, p.color1 || '#F2F5F9'); g.addColorStop(1, p.color2 || '#C9D6E8'); x.fillStyle = g; x.fillRect(0, 0, w, h);
      }
      return [{ name: 'bg-' + w + 'x' + h + '.png', blob: await canvasToBlob(c, 'image/png') }];
    },
    async iconpack(st, p) {
      var src = st.files[0], preset = p.preset || 'web';
      var sizes = preset === 'web' ? [16, 32, 48] : preset === 'mobile' ? [180, 192, 512] : [16, 24, 32, 48, 64, 128, 180, 192, 512];
      var s = Math.min(src.width, src.height);
      var out = [], pngForIco = [];
      var base = makeCanvas(s, s), bx = base.getContext('2d');
      if (!p.transparent) fillBg(base, p.bg || '#FFFFFF');
      bx.imageSmoothingQuality = 'high';
      var scale = Math.min(s / src.width, s / src.height), dw = src.width * scale, dh = src.height * scale;
      bx.drawImage(src.img, (s - dw) / 2, (s - dh) / 2, dw, dh);
      for (var i = 0; i < sizes.length; i++) {
        var sz = sizes[i], c = makeCanvas(sz, sz), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(base, 0, 0, sz, sz);
        var blob = await canvasToBlob(c, 'image/png');
        out.push({ name: 'icon-' + sz + 'x' + sz + '.png', blob: blob, kind: 'png', size: sz });
        if ([16, 32, 48].indexOf(sz) !== -1) pngForIco.push({ size: sz, bytes: new Uint8Array(await blob.arrayBuffer()) });
      }
      if ((preset === 'web' || preset === 'all') && pngForIco.length) {
        // 与旧站一致：favicon.ico 只内嵌 16/32/48 三档 PNG
        out.push({ name: 'favicon.ico', blob: makeIco(pngForIco), kind: 'ico' });
      }
      return out;
    },
    async barcode(st, p) {
      var lines = String(p.data || '').split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
      if (!lines.length) throw new Error('还没有填条码数据，一行一条，比如 6901234567892');
      if (lines.length > 50) throw new Error('一次最多 50 条，这次有 ' + lines.length + ' 条');
      var kind = p.type || 'code128', auto = !!p.auto_check, good = [], bad = [];
      lines.forEach(function (raw, idx) {
        var r = kind === 'code128' ? bc128(raw) : kind === 'code39' ? bc39(raw) : bcEan(raw, kind, auto);
        if (r.err) bad.push('第 ' + (idx + 1) + ' 行' + r.err); else good.push({ bin: r.bin, text: r.text });
      });
      if (!good.length) throw new Error('全部 ' + bad.length + ' 条都没有生成：' + bad[0]);
      var measure = makeCanvas(10, 10).getContext('2d');
      var geoms = good.map(function (g) { return bcGeom(g.bin, g.text, p, measure); });
      var maxW = 0, maxH = 0; geoms.forEach(function (g) { maxW = Math.max(maxW, g.W); maxH = Math.max(maxH, g.H); });
      var out = [], warn = bad.length ? '跳过 ' + bad.length + ' 条（' + bad.slice(0, 3).join('；') + (bad.length > 3 ? '…' : '') + '）' : '';
      if (p.output === 'strip') {
        var gap = 20, pad = 20, W = maxW + pad * 2, H = pad + good.length * (maxH + gap);
        targetPixels(W, H);
        var c = makeCanvas(W, H), x = fillBg(c, '#FFFFFF'), y = pad;
        geoms.forEach(function (gm, i) { bcDraw(x, gm, good[i].bin, good[i].text, Math.round((W - gm.W) / 2), y); y += maxH + gap; });
        out.push({ name: 'barcodes-strip.png', blob: await canvasToBlob(c, 'image/png'), note: good.length + ' 条' + (warn ? ' · ' + warn : '') });
      } else {
        var pageW = 2480, pageH = 3508, pad = 60, gapX = 24, gapY = 24;
        var cols = clamp(Math.round(num(p.cols, 3)), 1, 8), cellW = maxW + gapX, cellH = maxH + gapY;
        var fitCols = Math.floor((pageW - 2 * pad + gapX) / cellW);
        if (fitCols < 1) throw new Error('条码太宽，A4 一行放不下一个：把「最细条宽度」或「四周留白」调小一点');
        cols = Math.min(cols, fitCols);
        var rowsPer = Math.floor((pageH - 2 * pad + gapY) / cellH);
        if (rowsPer < 1) throw new Error('条码太高，A4 一页放不下一个：把「条码高度」调小一点');
        var perPage = cols * rowsPer, pages = Math.ceil(good.length / perPage), idx = 0;
        for (var pg = 1; pg <= pages; pg++) {
          var pc = makeCanvas(pageW, pageH), px = fillBg(pc, '#FFFFFF');
          for (var slot = 0; slot < perPage && idx < good.length; slot++, idx++) {
            var gm2 = geoms[idx], col = slot % cols, row = Math.floor(slot / cols);
            var cx = pad + col * cellW + Math.round((cellW - gapX - gm2.W) / 2), cy = pad + row * cellH;
            var bgW = Math.max(gm2.W, cellW - gapX), bgH = Math.max(gm2.H, cellH - gapY); px.fillStyle = '#FFFFFF'; px.fillRect(pad + col * cellW, cy, bgW, bgH);
            bcDraw(px, gm2, good[idx].bin, good[idx].text, cx, cy);
          }
          out.push({ name: 'barcodes-A4-page' + pg + '.png', blob: await canvasToBlob(pc, 'image/png'), note: '第 ' + pg + '/' + pages + ' 页 · ' + Math.min(perPage, good.length - (pg - 1) * perPage) + ' 条' + (pg === 1 && warn ? ' · ' + warn : '') });
        }
      }
      return out;
    },
    async targetsize(st, p) {
      var src = st.files[0], target = clamp(num(p.target_kb, 100), 5, 5000) * 1024;
      var fmt = p.format || 'auto'; if (fmt === 'auto') fmt = srcKind(src.file) === 'webp' ? 'webp' : 'jpg';
      var mime = fmt === 'webp' ? 'image/webp' : 'image/jpeg', ext = fmt === 'webp' ? 'webp' : 'jpg';
      var allowShrink = !!p.allow_shrink;
      function encode(scale, q) {
        var w = Math.max(1, Math.round(src.width * scale)), h = Math.max(1, Math.round(src.height * scale));
        var c = makeCanvas(w, h), x = c.getContext('2d');
        if (mime === 'image/jpeg') { x.fillStyle = '#FFFFFF'; x.fillRect(0, 0, w, h); }
        x.imageSmoothingQuality = 'high'; x.drawImage(src.img, 0, 0, w, h);
        return canvasToBlob(c, mime, q / 100).then(function (b) { return { blob: b, w: w, h: h, q: q }; });
      }
      var scale = 1, best = null, last = null;
      for (var attempt = 0; attempt < 9; attempt++) {
        targetPixels(src.width * scale, src.height * scale);
        var lo = 20, hi = 95, localBest = null, q25 = null, q95 = null;
        while (lo <= hi) {
          var mid = Math.round((lo + hi) / 2), r = await encode(scale, mid);
          if (mid === 25) q25 = r; if (mid === 95) q95 = r;
          if (r.blob.size <= target) { if (!localBest || r.q > localBest.q) localBest = r; lo = mid + 1; }
          else hi = mid - 1;
        }
        if (localBest) { best = localBest; break; }
        q25 = q25 || await encode(scale, 25); q95 = q95 || await encode(scale, 95); last = q25;
        if (!allowShrink) { best = q25; break; }
        scale *= 0.85;
      }
      if (!best) best = last;
      if (!best) throw new Error('无法压缩图片');
      var note = best.blob.size <= target ? ('已达到目标 ≤ ' + Math.round(target / 1024) + ' KB') : ('已压到最小可行值，但仍大于目标（实际 ' + bytes(best.blob.size) + '）');
      return [{ name: baseName(src.name) + '-target.' + ext, blob: best.blob, note: note + ' · ' + best.w + '×' + best.h + ' · 质量 ' + best.q }];
    }
  };

  // ---------------- 实时预览绘制（小尺寸画布，快速反馈；导出仍走 RUNNERS 全分辨率） ----------------
  function fitDims(ow, oh, maxW, maxH) {
    ow = Math.max(1, num(ow, 1)); oh = Math.max(1, num(oh, 1));
    var sc = Math.min(1, maxW / ow, maxH / oh);
    return { w: Math.max(1, Math.round(ow * sc)), h: Math.max(1, Math.round(oh * sc)) };
  }
  function resizeLiveDims(src, p) {
    return computeResizeDims(src.width, src.height, p);
  }
  function watermarkMetrics(w, h, p, st) {
    var type = p.type === 'image' ? 'image' : 'text', tw, th, wmImg = null, text = '', size = 0, lines = null, lh = 0;
    if (type === 'image') {
      wmImg = st && st.wmImg ? (st.wmImg.img || st.wmImg) : null;
      if (!wmImg || !wmImg.width || !wmImg.height) return null;
      var wmW = Math.max(1, Math.round(w * clamp(num(p.wm_scale, 28), 5, 100) / 100));
      tw = wmW; th = Math.max(1, Math.round(wmImg.height * wmW / Math.max(1, wmImg.width)));
    } else {
      text = p.text || 'chuantu.de';
      size = clamp(num(p.font_size, 28), 8, 300);
      var mm = wmTextMetrics(text, size);
      tw = mm.tw; th = mm.th; lines = mm.lines; lh = mm.lh;
    }
    var margin = Math.max(0, Math.round(num(p.margin, 18))), pos = p.position || 'br', dx, dy;
    if (pos === 'free') {
      // 旧站 free 坐标是水印左上角百分比（不是中心）
      dx = clamp(Math.round(num(p.wx, 70) / 100 * w), 0, Math.max(0, Math.round(w - tw)));
      dy = clamp(Math.round(num(p.wy, 90) / 100 * h), 0, Math.max(0, Math.round(h - th)));
    } else {
      var cols = { lt: 0, ml: 0, bl: 0, tc: 1, mc: 1, bc: 1, tr: 2, mr: 2, br: 2 }, rows = { lt: 0, tc: 0, tr: 0, ml: 1, mc: 1, mr: 1, bl: 2, bc: 2, br: 2 };
      var col = cols[pos] == null ? 2 : cols[pos], row = rows[pos] == null ? 2 : rows[pos];
      dx = col === 0 ? margin : col === 1 ? (w - tw) / 2 : w - tw - margin;
      dy = row === 0 ? margin : row === 1 ? (h - th) / 2 : h - th - margin;
      dx = Math.max(0, Math.round(dx)); dy = Math.max(0, Math.round(dy));
    }
    return { type: type, tw: tw, th: th, dx: dx, dy: dy, wmImg: wmImg, text: text, size: size, lines: lines, lh: lh };
  }
  function drawPreviewSource(ctx, img, w, h) { ctx.drawImage(img, 0, 0, w, h); }
  function previewSrcCanvas(src, w, h) {
    var c = makeCanvas(w, h), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src.img, 0, 0, w, h); return c;
  }
  function previewSrcWithBg(f, w, h, bg) {
    var c = makeCanvas(w, h), x = c.getContext('2d');
    if (bg) { x.fillStyle = bg; x.fillRect(0, 0, w, h); }
    x.imageSmoothingQuality = 'high'; x.drawImage(f.img, 0, 0, w, h);
    return c;
  }
  function decodePreviewBlob(blob) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(blob), img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('预览解码失败')); };
      img.src = url;
    });
  }
  async function encodePreviewImage(base, mime, quality) {
    var blob = await canvasToBlob(base, mime, quality);
    return { img: await decodePreviewBlob(blob), size: blob.size };
  }
  var LIVE_BUILD = {
    async compress(st, p) {
      var f = st.files[0], fr = fitDims(f.width, f.height, 760, 520), type = f.file.type;
      var mime = type === 'image/webp' ? 'image/webp' : (type === 'image/png' ? 'image/png' : 'image/jpeg');
      var q = clamp(num(p.quality, 82), 30, 100) / 100;
      var isPng = mime === 'image/png';
      var base = previewSrcWithBg(f, fr.w, fr.h, mime === 'image/jpeg' ? '#FFFFFF' : null);
      if (st.showOriginal) return { w: fr.w, h: fr.h, cap: f.name + ' · ' + f.width + '×' + f.height + ' · 原图', paint: function (ctx, w, h) { drawPreviewSource(ctx, f.img, w, h); } };
      if (isPng) {
        var lv = clamp(Math.round(num(p.png_level, 9)), 0, 9);
        var pngBlob = await canvasToPngBlob(base, lv);
        return { w: fr.w, h: fr.h, cap: f.name + ' · ' + f.width + '×' + f.height + ' · PNG 无损重编码 · 压缩级别 ' + lv + '（预览 ' + bytes(pngBlob.size) + '，导出按原尺寸）', paint: function (ctx, w, h) { ctx.drawImage(base, 0, 0, w, h); } };
      }
      var enc = await encodePreviewImage(base, mime, q);
      return {
        w: fr.w, h: fr.h,
        cap: f.name + ' · 实时' + (mime === 'image/webp' ? 'WebP' : 'JPG') + '压缩预览 · 质量 ' + Math.round(q * 100) + '%（导出按原尺寸重编码）',
        paint: function (ctx, w, h) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(enc.img, 0, 0, w, h); }
      };
    },
    resize(st, p) {
      var f = st.files[0], d = resizeLiveDims(f, p), fr = fitDims(d.w, d.h, 760, 520);
      var pct = f.width ? Math.round(d.w / f.width * 100) : 100;
      return {
        w: fr.w, h: fr.h,
        cap: f.name + ' · 原图 ' + f.width + '×' + f.height + ' → 输出 ' + d.w + '×' + d.h + ' px（' + pct + '%）· 拖动边框或四角调整',
        paint: function (ctx, w, h) { ctx.imageSmoothingQuality = 'high'; drawPreviewSource(ctx, f.img, w, h); }
      };
    },
    rotate(st, p) {
      var f = st.files[0], angle = Number(p.angle) || 0, flip = p.flip || 'none', swapped = angle === 90 || angle === 270;
      var ow = swapped ? f.height : f.width, oh = swapped ? f.width : f.height, fr = fitDims(ow, oh, 760, 520);
      return {
        w: fr.w, h: fr.h, cap: f.name + ' · 输出 ' + ow + '×' + oh + ' px',
        paint: function (ctx, w, h) {
          ctx.save(); ctx.translate(w / 2, h / 2); ctx.rotate(angle * Math.PI / 180);
          var fx = (flip === 'h' || flip === 'both') ? -1 : 1, fy = (flip === 'v' || flip === 'both') ? -1 : 1;
          ctx.scale(fx, fy);
          var dw = swapped ? h : w, dh = swapped ? w : h;
          ctx.drawImage(f.img, -dw / 2, -dh / 2, dw, dh); ctx.restore();
        }
      };
    },
    async convert(st, p) {
      var f = st.files[0], fmt = p.format || 'jpg', mime = fmt === 'png' ? 'image/png' : fmt === 'webp' ? 'image/webp' : 'image/jpeg';
      var fr = fitDims(f.width, f.height, 760, 520), q = clamp(num(p.quality, 85), 30, 100) / 100;
      var base = previewSrcWithBg(f, fr.w, fr.h, fmt === 'jpg' ? (p.bg || '#FFFFFF') : null);
      var cap = f.name + ' · 实时 ' + String(fmt).toUpperCase() + ' 预览' + (fmt === 'png' ? ' · 无损' : ' · 质量 ' + Math.round(q * 100) + '%') + ' · 输出 ' + f.width + '×' + f.height;
      if (fmt === 'png') return { w: fr.w, h: fr.h, cap: cap, paint: function (ctx, w, h) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(base, 0, 0, w, h); } };
      if (st.showOriginal) return { w: fr.w, h: fr.h, cap: f.name + ' · ' + f.width + '×' + f.height + ' · 原图', paint: function (ctx, w, h) { drawPreviewSource(ctx, f.img, w, h); } };
      var enc = await encodePreviewImage(base, mime, q);
      return { w: fr.w, h: fr.h, cap: cap, paint: function (ctx, w, h) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(enc.img, 0, 0, w, h); } };
    },
    async exif(st, p) {
      var f = st.files[0], fr = fitDims(f.width, f.height, 760, 520), type = f.file.type;
      var isPng = type === 'image/png', isWebp = type === 'image/webp', mime = isPng ? 'image/png' : isWebp ? 'image/webp' : 'image/jpeg';
      var q = clamp(num(p.quality, 92), 30, 100) / 100;
      var base = previewSrcWithBg(f, fr.w, fr.h, (!isPng && !isWebp) ? '#FFFFFF' : null);
      var cap = f.name + ' · 实时重编码预览 · ' + (isPng ? 'PNG 无损' : (isWebp ? 'WebP' : 'JPG') + ' 质量 ' + Math.round(q * 100) + '%') + ' · 导出时移除 EXIF 并重编码';
      if (isPng) return { w: fr.w, h: fr.h, cap: cap, paint: function (ctx, w, h) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(base, 0, 0, w, h); } };
      if (st.showOriginal) return { w: fr.w, h: fr.h, cap: f.name + ' · ' + f.width + '×' + f.height + ' · 原图', paint: function (ctx, w, h) { drawPreviewSource(ctx, f.img, w, h); } };
      var enc = await encodePreviewImage(base, mime, q);
      return { w: fr.w, h: fr.h, cap: cap, paint: function (ctx, w, h) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(enc.img, 0, 0, w, h); } };
    },
    watermark(st, p) {
      var f = st.files[0], fr = fitDims(f.width, f.height, 760, 520);
      var m = watermarkMetrics(f.width, f.height, p, st);
      return {
        w: fr.w, h: fr.h,
        cap: f.name + ' · ' + f.width + '×' + f.height + (p.type === 'image' && !st.wmImg ? ' · 请选择 PNG 水印图后拖动位置' : ' · 直接在预览图上拖动水印调整位置'),
        paint: function (ctx, w, h) {
          drawPreviewSource(ctx, f.img, w, h);
          var mm = watermarkMetrics(f.width, f.height, p, st);
          if (!mm) return;
          var sc = w / f.width;
          ctx.save(); ctx.scale(sc, sc);
          if (mm.type === 'image') {
            ctx.globalAlpha = clamp(num(p.wm_opacity, 85), 5, 100) / 100;
            ctx.drawImage(mm.wmImg, mm.dx, mm.dy, mm.tw, mm.th);
          } else {
            ctx.globalAlpha = clamp(num(p.opacity, 65), 5, 100) / 100;
            ctx.fillStyle = p.color || '#FFFFFF';
            ctx.font = wmFont(mm.size); ctx.textAlign = 'left'; ctx.textBaseline = 'top';
            for (var i = 0; i < mm.lines.length; i++) {
              var lw = ctx.measureText(mm.lines[i]).width;
              ctx.fillText(mm.lines[i], Math.round(mm.dx + (mm.tw - lw) / 2), mm.dy + mm.lh * i);
            }
          }
          ctx.restore();
        }
      };
    },
    round(st, p) {
      var f = st.files[0], fr = fitDims(f.width, f.height, 760, 520), radius = num(p.radius, 24), transparent = p.bgmode !== 'color';
      return {
        w: fr.w, h: fr.h, cap: f.name + ' · ' + (radius <= 0 ? '圆形头像' : '圆角 ' + clamp(radius, 0, 2000) + ' px'),
        paint: function (ctx, w, h) {
          var src = previewSrcCanvas(f, w, h);
          var rPrev = radius > 0 ? radius * (w / f.width) : 0;
          var out = gdRoundCanvas(src, rPrev, transparent, p.bg || '#FFFFFF');
          ctx.drawImage(out, 0, 0);
        }
      };
    },
    adjust(st, p) {
      var f = st.files[0], fr = fitDims(f.width, f.height, 760, 520);
      return {
        w: fr.w, h: fr.h, cap: f.name + ' · ' + f.width + '×' + f.height + ' · 实时调色预览（与旧站 GD 同一套算法）',
        paint: function (ctx, w, h) {
          var src = previewSrcCanvas(f, w, h);
          var out = gdAdjustCanvas(src, p, w / f.width);
          ctx.drawImage(out, 0, 0);
        }
      };
    },
    border(st, p) {
      var f = st.files[0], bw = clamp(Math.round(num(p.width, 20)), 1, 2000), color = p.color || '#FFFFFF', inMode = p.mode === 'in';
      var shown = inMode ? Math.min(bw, Math.floor(Math.min(f.width, f.height) / 2)) : bw;
      var ow = inMode ? f.width : f.width + bw * 2, oh = inMode ? f.height : f.height + bw * 2, fr = fitDims(ow, oh, 760, 520);
      return {
        w: fr.w, h: fr.h, cap: f.name + ' · 输出 ' + ow + '×' + oh + ' px · 边框 ' + shown + 'px',
        paint: function (ctx, w, h) {
          if (inMode) {
            drawPreviewSource(ctx, f.img, w, h);
            var b = shown * (w / f.width); ctx.fillStyle = color;
            ctx.fillRect(0, 0, w, b); ctx.fillRect(0, h - b, w, b); ctx.fillRect(0, 0, b, h); ctx.fillRect(w - b, 0, b, h);
          } else {
            var bs = bw * (w / ow); ctx.fillStyle = color; ctx.fillRect(0, 0, w, h);
            ctx.imageSmoothingQuality = 'high'; ctx.drawImage(f.img, bs, bs, w - 2 * bs, h - 2 * bs);
          }
        }
      };
    },
    async bgfill(st, p) {
      var f = st.files[0], fr = fitDims(f.width, f.height, 760, 520), jpg = p.format !== 'png';
      var q = clamp(num(p.quality, 92), 50, 100) / 100;
      var base = previewSrcWithBg(f, fr.w, fr.h, p.bg || '#FFFFFF');
      var cap = f.name + ' · 实时预览 · 垫底色 ' + (p.bg || '#FFFFFF') + ' · 输出 ' + (jpg ? 'JPG 质量 ' + Math.round(q * 100) + '%' : 'PNG 无损');
      if (!jpg) return { w: fr.w, h: fr.h, cap: cap, paint: function (ctx, w, h) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(base, 0, 0, w, h); } };
      if (st.showOriginal) return { w: fr.w, h: fr.h, cap: f.name + ' · ' + f.width + '×' + f.height + ' · 原图', paint: function (ctx, w, h) { drawPreviewSource(ctx, f.img, w, h); } };
      var enc = await encodePreviewImage(base, 'image/jpeg', q);
      return { w: fr.w, h: fr.h, cap: cap, paint: function (ctx, w, h) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(enc.img, 0, 0, w, h); } };
    },
    mosaic(st, p) {
      var f = st.files[0], fr = fitDims(f.width, f.height, 760, 520), all = p.area === 'all';
      var rx = 0, ry = 0, rw = f.width, rh = f.height;
      if (!all) {
        rx = clamp(Math.round(num(p.x, 0)), 0, f.width - 1); ry = clamp(Math.round(num(p.y, 0)), 0, f.height - 1);
        rw = num(p.w, 0) > 0 ? Math.min(Math.round(num(p.w, 0)), f.width - rx) : f.width - rx;
        rh = num(p.h, 0) > 0 ? Math.min(Math.round(num(p.h, 0)), f.height - ry) : f.height - ry;
      }
      rw = Math.max(0, rw); rh = Math.max(0, rh);
      var modeLabel = p.mode === 'blur' ? '高斯模糊' : '马赛克';
      return {
        w: fr.w, h: fr.h,
        cap: f.name + ' · ' + f.width + '×' + f.height + ' · ' + (all ? '整图' + modeLabel : '选区 ' + rw + '×' + rh + ' px · 拖动框调整位置'),
        paint: function (ctx, w, h) {
          var base = previewSrcCanvas(f, w, h);
          if (rw <= 0 || rh <= 0) { ctx.drawImage(base, 0, 0); return; }
          var block = clamp(Math.round(num(p.block, 14)), 2, 200), sx = w / f.width, sy = h / f.height;
          var blockPrev = Math.max(1, Math.round(block * sx));
          if (all) {
            var out = p.mode === 'blur' ? gdGaussianBlurCanvas(base, Math.max(1, Math.round(block / 8))) : gdPixelateAverageCanvas(base, blockPrev);
            ctx.drawImage(out, 0, 0);
            return;
          }
          ctx.drawImage(base, 0, 0);
          var pxx = Math.round(rx * sx), pyy = Math.round(ry * sy), pww = Math.max(1, Math.round(rw * sx)), phh = Math.max(1, Math.round(rh * sy));
          var tmp = makeCanvas(pww, phh), tx = tmp.getContext('2d'); tx.drawImage(base, pxx, pyy, pww, phh, 0, 0, pww, phh);
          var cut = p.mode === 'blur' ? gdGaussianBlurCanvas(tmp, Math.max(1, Math.round(block / 8))) : gdPixelateAverageCanvas(tmp, blockPrev);
          ctx.drawImage(cut, pxx, pyy);
        }
      };
    },
    merge(st, p) {
      var imgs = st.files;
      if (!imgs.length) return { empty: '选择至少 2 张图片后在这里实时预览' };
      if (imgs.length === 1) {
        var f0 = imgs[0], fr0 = fitDims(f0.width, f0.height, 760, 520);
        return { w: fr0.w, h: fr0.h, cap: f0.name + ' · 再添加 1 张图片开始拼接', paint: function (ctx, w, h) { drawPreviewSource(ctx, f0.img, w, h); } };
      }
      var lo = mergeLayout(imgs, p), W = lo.W, H = lo.H, dir = lo.dir, gap = lo.gap, bg = lo.bg, items = lo.items;
      var fr = fitDims(W, H, 760, 520);
      return {
        w: fr.w, h: fr.h, cap: imgs.length + ' 张 · 输出 ' + W + '×' + H + ' px · 拖动左侧缩略图可调整顺序',
        paint: function (ctx, w, h) {
          ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
          var sx = w / W, sy = h / H, pos = 0;
          ctx.imageSmoothingQuality = 'high';
          items.forEach(function (it) {
            if (dir === 'v') { ctx.drawImage(it.f.img, 0, pos * sy, it.w * sx, it.h * sy); pos += it.h + gap; }
            else { ctx.drawImage(it.f.img, pos * sx, 0, it.w * sx, it.h * sy); pos += it.w + gap; }
          });
        }
      };
    },
    split(st, p) {
      var f = st.files[0], fr = fitDims(f.width, f.height, 760, 520);
      var rows = clamp(Math.round(num(p.rows, 3)), 1, 12), cols = clamp(Math.round(num(p.cols, 3)), 1, 12);
      return {
        w: fr.w, h: fr.h, cap: f.name + ' · ' + rows + ' 行 × ' + cols + ' 列 = ' + (rows * cols) + ' 张 · 蓝线为切分位置',
        paint: function (ctx, w, h) {
          drawPreviewSource(ctx, f.img, w, h);
          ctx.save();
          for (var c = 1; c < cols; c++) { var x = Math.round(Math.floor(f.width / cols) * c * w / f.width) + .5; ctx.strokeStyle = 'rgba(255,255,255,.92)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); ctx.strokeStyle = '#5365e9'; ctx.lineWidth = 1.3; ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
          for (var r = 1; r < rows; r++) { var y = Math.round(Math.floor(f.height / rows) * r * h / f.height) + .5; ctx.strokeStyle = 'rgba(255,255,255,.92)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); ctx.strokeStyle = '#5365e9'; ctx.lineWidth = 1.3; ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
          ctx.restore();
        }
      };
    },
    emboss(st, p) {
      var f = st.files[0], fr = fitDims(f.width, f.height, 760, 520);
      return {
        w: fr.w, h: fr.h, cap: f.name + ' · 浮雕效果实时预览',
        paint: function (ctx, w, h) {
          var src = previewSrcCanvas(f, w, h);
          var out = gdConvolveCanvas(src, [1.5, 0, 0, 0, 0, 0, 0, 0, -1.5], 1, 127);
          if (p.gray) out = gdGrayCanvas(out);
          if (p.invert) out = gdNegateCanvas(out);
          ctx.drawImage(out, 0, 0);
        }
      };
    },
    edge(st, p) {
      var f = st.files[0], fr = fitDims(f.width, f.height, 760, 520);
      return {
        w: fr.w, h: fr.h, cap: f.name + ' · 边缘线稿实时预览',
        paint: function (ctx, w, h) {
          var base = previewSrcCanvas(f, w, h);
          var out = gdLineArtCanvas(base, p.look !== 'dark');
          ctx.drawImage(out, 0, 0);
        }
      };
    },
    sketch(st, p) {
      var f = st.files[0], fr = fitDims(f.width, f.height, 760, 520);
      return {
        w: fr.w, h: fr.h, cap: f.name + ' · 铅笔素描实时预览',
        paint: function (ctx, w, h) {
          var base = previewSrcCanvas(f, w, h);
          var out = gdSketchCanvas(base, p);
          ctx.drawImage(out, 0, 0);
        }
      };
    },
    duotone(st, p) {
      var f = st.files[0], fr = fitDims(f.width, f.height, 760, 520), dark = hexToRgb(p.dark || '#1B3A5C'), light = hexToRgb(p.light || '#F4C95D');
      return {
        w: fr.w, h: fr.h, cap: f.name + ' · 双色调实时预览',
        paint: function (ctx, w, h) {
          var src = previewSrcCanvas(f, w, h), out = mapPixels(src, function (px) {
            var l = gdGrayPixel(px.r, px.g, px.b) / 255;
            px.r = phpRound(dark[0] + (light[0] - dark[0]) * l); px.g = phpRound(dark[1] + (light[1] - dark[1]) * l); px.b = phpRound(dark[2] + (light[2] - dark[2]) * l); px.a = 255;
          });
          ctx.drawImage(out, 0, 0);
        }
      };
    },
    woodcut(st, p) {
      var f = st.files[0], fr = fitDims(f.width, f.height, 760, 520), th = clamp(num(p.threshold, 50), 5, 95) * 2.55, inv = !!p.invert;
      return {
        w: fr.w, h: fr.h, cap: f.name + ' · 版画阈值实时预览',
        paint: function (ctx, w, h) {
          var src = previewSrcCanvas(f, w, h), out = mapPixels(src, function (px) {
            var l = gdGrayPixel(px.r, px.g, px.b), black = l < th; if (inv) black = !black;
            if (black) { px.r = 20; px.g = 20; px.b = 20; } else { px.r = 245; px.g = 245; px.b = 242; }
            px.a = 255;
          });
          ctx.drawImage(out, 0, 0);
        }
      };
    },
    aged(st, p) {
      var f = st.files[0], fr = fitDims(f.width, f.height, 760, 520);
      return {
        w: fr.w, h: fr.h, cap: f.name + ' · 做旧色调实时预览',
        paint: function (ctx, w, h) {
          var src = previewSrcCanvas(f, w, h), out = gdAgedCanvas(src, p);
          ctx.drawImage(out, 0, 0);
        }
      };
    },
    dither(st, p) {
      var f = st.files[0], levels = clamp(Math.round(num(p.levels, 4)), 2, 16), maxpx = clamp(Math.round(num(p.maxpx, 1400)), 200, 2400);
      var sc = Math.min(1, maxpx / Math.max(f.width, f.height)), ow = Math.max(1, Math.round(f.width * sc)), oh = Math.max(1, Math.round(f.height * sc)), fr = fitDims(ow, oh, 760, 520);
      return {
        w: fr.w, h: fr.h, cap: f.name + ' · ' + levels + ' 级抖动 · 输出 ' + ow + '×' + oh,
        paint: function (ctx, w, h) {
          var base = flattenWhite(previewSrcCanvas(f, w, h));
          var out = gdDitherCanvas(base, levels);
          ctx.drawImage(out, 0, 0);
        }
      };
    },
    noise(st, p) {
      var f = st.files[0], fr = fitDims(f.width, f.height, 760, 520), strength = clamp(num(p.strength, 20), 1, 200), colorful = !!p.colorful;
      return {
        w: fr.w, h: fr.h, cap: f.name + ' · 噪点预览（导出时按原图尺寸重新撒点）',
        paint: function (ctx, w, h) {
          var base = previewSrcCanvas(f, w, h);
          var seed = (Math.floor(strength * 7919 + (colorful ? 104729 : 0)) >>> 0) || 1;
          var rnd = function () { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
          var out = gdNoiseCanvas(base, strength, colorful, rnd);
          ctx.drawImage(out, 0, 0);
        }
      };
    },
    solidbg(st, p) {
      var W = clamp(Math.round(num(p.width, 1200)), 1, 8000), H = clamp(Math.round(num(p.height, 800)), 1, 8000), fr = fitDims(W, H, 760, 520);
      return {
        w: fr.w, h: fr.h, cap: '背景图实时预览 · ' + W + '×' + H + ' px',
        paint: function (ctx, w, h) {
          if (p.mode === 'solid') { ctx.fillStyle = p.color1 || '#F2F5F9'; ctx.fillRect(0, 0, w, h); }
          else { var g = p.mode === 'gradient_h' ? ctx.createLinearGradient(0, 0, w, 0) : ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, p.color1 || '#F2F5F9'); g.addColorStop(1, p.color2 || '#C9D6E8'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); }
        }
      };
    },
    iconpack(st, p) {
      var f = st.files[0], preset = p.preset || 'web', fr = fitDims(1, 1, 520, 520);
      var sizeText = preset === 'web' ? '16 / 32 / 48 + favicon.ico' : preset === 'mobile' ? '180 / 192 / 512' : '16~512 全套 + favicon.ico';
      return {
        w: fr.w, h: fr.h, cap: f.name + ' · 补边方形预览 · 输出 ' + sizeText,
        paint: function (ctx, w, h) {
          if (!p.transparent) { ctx.fillStyle = p.bg || '#FFFFFF'; ctx.fillRect(0, 0, w, h); }
          var sc = Math.min(w / f.width, h / f.height), dw = f.width * sc, dh = f.height * sc;
          ctx.imageSmoothingQuality = 'high'; ctx.drawImage(f.img, (w - dw) / 2, (h - dh) / 2, dw, dh);
        }
      };
    },
    barcode(st, p) {
      var lines = String(p.data || '').split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
      if (!lines.length) return { empty: '填写条码数据后在这里实时预览' };
      if (lines.length > 50) return { empty: '一次最多 50 条，请减少到 50 条以内' };
      var kind = p.type || 'code128', auto = !!p.auto_check, good = [], firstErr = '';
      lines.forEach(function (raw) { var r = kind === 'code128' ? bc128(raw) : kind === 'code39' ? bc39(raw) : bcEan(raw, kind, auto); if (r.err) { if (!firstErr) firstErr = r.err; } else good.push({ bin: r.bin, text: r.text }); });
      if (!good.length) return { empty: '条码暂时无法预览：' + (firstErr || '数据格式不对') };
      var measure = makeCanvas(10, 10).getContext('2d');
      var geoms = good.map(function (g) { return bcGeom(g.bin, g.text, p, measure); });
      var maxW = 0, maxH = 0; geoms.forEach(function (g) { maxW = Math.max(maxW, g.W); maxH = Math.max(maxH, g.H); });
      if (p.output === 'strip') {
        var gap = 20, pad = 20, W = maxW + pad * 2, H = pad + good.length * (maxH + gap), fr = fitDims(W, H, 760, 520);
        return {
          w: fr.w, h: fr.h, cap: good.length + ' 条 · 长图 ' + W + '×' + H + ' px' + (firstErr ? ' · 已跳过 ' + (lines.length - good.length) + ' 条无效数据' : ''),
          paint: function (ctx, w, h) {
            ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, w, h);
            ctx.save(); ctx.scale(w / W, h / H);
            var y = pad; geoms.forEach(function (gm, i) { bcDraw(ctx, gm, good[i].bin, good[i].text, Math.round((W - gm.W) / 2), y); y += maxH + gap; });
            ctx.restore();
          }
        };
      }
      var pageW = 2480, pageH = 3508, pad2 = 60, gapX = 24, gapY = 24;
      var cols = clamp(Math.round(num(p.cols, 3)), 1, 8), cellW = maxW + gapX, cellH = maxH + gapY;
      var fitCols = Math.floor((pageW - 2 * pad2 + gapX) / cellW);
      if (fitCols < 1) return { empty: '条码太宽，A4 一行放不下一个：把「最细条宽度」或「四周留白」调小一点' };
      cols = Math.min(cols, fitCols);
      var rowsPer = Math.floor((pageH - 2 * pad2 + gapY) / cellH);
      if (rowsPer < 1) return { empty: '条码太高，A4 一页放不下一个：把「条码高度」调小一点' };
      var perPage = cols * rowsPer, pages = Math.ceil(good.length / perPage), fr2 = fitDims(pageW, pageH, 760, 520);
      return {
        w: fr2.w, h: fr2.h, cap: good.length + ' 条 · A4 共 ' + pages + ' 页 · 当前预览第 1 页',
        paint: function (ctx, w, h) {
          ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, w, h);
          ctx.save(); ctx.scale(w / pageW, h / pageH);
          var idx = 0;
          for (var slot = 0; slot < perPage && idx < good.length; slot++, idx++) {
            var gm = geoms[idx], col = slot % cols, row = Math.floor(slot / cols);
            var cx = pad2 + col * cellW + Math.round((cellW - gapX - gm.W) / 2), cy = pad2 + row * cellH;
            bcDraw(ctx, gm, good[idx].bin, good[idx].text, cx, cy);
          }
          ctx.restore();
        }
      };
    },
    async targetsize(st, p) {
      var f = st.files[0], fr = fitDims(f.width, f.height, 760, 520);
      var fmt = p.format || 'auto'; if (fmt === 'auto') fmt = srcKind(f.file) === 'webp' ? 'webp' : 'jpg';
      var mime = fmt === 'webp' ? 'image/webp' : 'image/jpeg', ext = fmt === 'webp' ? 'WebP' : 'JPG';
      var target = clamp(num(p.target_kb, 100), 5, 5000) * 1024, allowShrink = !!p.allow_shrink;
      var capBase = f.name + ' · 实时估算预览（' + ext + '，按比例缩小计算）· 目标 ≤ ' + Math.round(target / 1024) + ' KB';
      if (st.showOriginal) return { w: fr.w, h: fr.h, cap: f.name + ' · ' + f.width + '×' + f.height + ' · 原图', paint: function (ctx, w, h) { drawPreviewSource(ctx, f.img, w, h); } };
      var base = previewSrcWithBg(f, fr.w, fr.h, mime === 'image/jpeg' ? '#FFFFFF' : null);
      // 将目标体积按预览像素占原图的比例折算，模拟同一套“降质量 / 缩尺寸”搜索
      var previewTarget = Math.max(512, target * (fr.w * fr.h) / (f.width * f.height));
      function drawScaled(scale) {
        var w = Math.max(1, Math.round(fr.w * scale)), h = Math.max(1, Math.round(fr.h * scale));
        var c = makeCanvas(w, h), x = c.getContext('2d');
        if (mime === 'image/jpeg') { x.fillStyle = '#FFFFFF'; x.fillRect(0, 0, w, h); }
        x.imageSmoothingQuality = 'high'; x.drawImage(base, 0, 0, w, h);
        return c;
      }
      var scale = 1, best = null, last = null;
      for (var attempt = 0; attempt < 9; attempt++) {
        var c = drawScaled(scale), lo = 20, hi = 95, localBest = null, q25 = null;
        while (lo <= hi) {
          var mid = Math.round((lo + hi) / 2), blob = await canvasToBlob(c, mime, mid / 100);
          if (mid === 25) q25 = { blob: blob, q: 25, w: c.width, h: c.height };
          if (blob.size <= previewTarget) { if (!localBest || mid > localBest.q) localBest = { blob: blob, q: mid, w: c.width, h: c.height }; lo = mid + 1; }
          else hi = mid - 1;
        }
        if (localBest) { best = localBest; break; }
        q25 = q25 || { blob: await canvasToBlob(c, mime, 0.25), q: 25, w: c.width, h: c.height };
        last = q25;
        if (!allowShrink) { best = q25; break; }
        scale *= 0.85;
      }
      if (!best) best = last || { blob: await canvasToBlob(base, mime, 0.25), q: 25, w: fr.w, h: fr.h };
      var enc = await decodePreviewBlob(best.blob);
      var cap = capBase + ' · 预计质量 ' + best.q + '%' + (best.w < fr.w ? ' · 预计缩至 ' + Math.round(best.w * f.width / fr.w) + '×' + Math.round(best.h * f.height / fr.h) + ' px' : ' · 保持原尺寸');
      return { w: best.w, h: best.h, cap: cap, paint: function (ctx, w, h) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(enc, 0, 0, w, h); } };
    }
  };

  // ---------------- 界面：工具索引 ----------------
  function renderIndex() {
    var root = $('#toolsRoot'); if (!root) return;
    var groups = [];
    TOOLS.forEach(function (t) { if (groups.indexOf(t.group) === -1) groups.push(t.group); });
    var html = '<div class="tool-indexbar">';
    html += '<div class="tool-search"><input type="search" id="toolsSearch" placeholder="搜索工具、格式或效果" aria-label="搜索工具、格式或效果"></div>';
    html += '<div class="tool-chips"><button type="button" class="chip is-on" data-group="">全部 ' + TOOLS.length + '</button>' + groups.map(function (g) { return '<button type="button" class="chip" data-group="' + esc(g) + '">' + esc(g) + '</button>'; }).join('') + '</div></div>';
    groups.forEach(function (g) {
      html += '<section class="tool-group" data-tool-group="' + esc(g) + '"><h2>' + esc(g) + ' <span class="small muted">' + TOOLS.filter(function (t) { return t.group === g; }).length + ' 个</span></h2><div class="tool-cards">';
      TOOLS.filter(function (t) { return t.group === g; }).forEach(function (t) {
        html += '<a class="tool-card" href="../tool/?t=' + encodeURIComponent(t.id) + '" data-search="' + esc((t.name + ' ' + t.desc + ' ' + t.id).toLowerCase()) + '"><span class="tool-glyph" aria-hidden="true">' + esc(t.glyph) + '</span><span class="tool-card-body"><strong>' + esc(t.name) + '</strong><small>' + esc(t.desc) + '</small></span></a>';
      });
      html += '</div></section>';
    });
    html += '<div class="empty" id="toolsEmpty" hidden>没有匹配的工具，换个关键词试试。</div>';
    root.innerHTML = html;
    var activeGroup = '', input = $('#toolsSearch'), empty = $('#toolsEmpty'), groupsEls = $$('.tool-group', root);
    function apply() {
      var q = (input.value || '').trim().toLowerCase(), any = false;
      groupsEls.forEach(function (gEl) {
        var key = gEl.getAttribute('data-tool-group'), cards = $$('.tool-card', gEl), vis = 0;
        cards.forEach(function (card) {
          var show = (!activeGroup || activeGroup === key) && (!q || card.getAttribute('data-search').indexOf(q) !== -1);
          card.hidden = !show; if (show) vis++;
        });
        var showGroup = vis > 0 && (!activeGroup || activeGroup === key); gEl.hidden = !showGroup; if (showGroup) any = true;
      });
      if (empty) empty.hidden = any;
    }
    input.addEventListener('input', apply);
    $$('.chip', root).forEach(function (chip) {
      chip.addEventListener('click', function () {
        activeGroup = chip.getAttribute('data-group') || '';
        $$('.chip', root).forEach(function (c) { c.classList.toggle('is-on', c === chip); });
        apply();
      });
    });
  }

  // ---------------- 界面：工具工作区 ----------------
  function renderTool() {
    var root = $('#toolRoot'); if (!root) return;
    var id = new URLSearchParams(location.search).get('t') || '';
    var t = TOOL_MAP[id];
    if (!t) { root.innerHTML = '<div class="card"><div class="notice warn">没有找到这个工具，可能已下线。<a href="../tools/">返回全部工具</a></div></div>'; return; }
    document.title = t.name + ' - 图片工具箱 - tools.chuantu.de';
    var st = { files: [], wmFile: null, wmImg: null, results: [], tool: t, showOriginal: false };
    var cropState = null, mosaicState = null;

    var fileBox = '';
    if (!t.nofile) {
      fileBox = '<div class="tool-filebox" id="toolFileBox"><input type="file" id="toolFile" accept="image/*" ' + (t.multi ? 'multiple' : '') + '><label for="toolFile" class="tool-filelabel"><span class="tool-fileicon">+</span><span id="toolFileText">' + (t.multi ? '选择至少 2 张图片（可多选/拖入）' : t.palette ? '选择一张图片开始取色' : '选择或拖入一张图片') + '</span></label></div>' +
        (t.multi ? '<div id="mergeList" class="merge-list" hidden aria-label="已选图片顺序，可拖动排序"></div>' : '');
    }
    var fieldsHtml = t.fields.map(function (f) { return fieldHtml(f); }).join('');
    var liveSubText = t.palette ? '点击或拖动图片取色' : t.id === 'crop' ? '拖动裁剪框调整选区' : t.id === 'mosaic' ? '拖动选区，实时看打码效果' : t.id === 'watermark' ? '拖动水印调整位置' : t.id === 'merge' ? '拖动缩略图排序，实时看拼接效果' : t.id === 'palette' ? '点击或拖动取色' : '调整参数，右侧立即看效果';
    root.innerHTML = '<div class="tool-layout">' +
      '<aside class="card tool-panel">' +
        '<div class="tool-title"><span class="tool-glyph">' + esc(t.glyph) + '</span><div><h1>' + esc(t.name) + '</h1><p class="small muted mb0">' + esc(t.desc) + '</p></div></div>' +
        fileBox +
        '<form id="toolForm" class="tool-form" autocomplete="off">' + fieldsHtml + '</form>' +
        '<div class="tool-actions"><button type="button" id="toolRun" class="btn">' + (t.palette ? '等待你在图片上点击取色' : '开始处理') + '</button>' + (t.nofile ? '' : '<button type="button" id="toolReset" class="btn ghost">换一张图</button>') + '</div>' +
        '<div id="toolMsg"></div>' +
        (t.note ? '<p class="tool-note">' + esc(t.note) + '</p>' : '') +
      '</aside>' +
      '<section class="card tool-stage">' +
        '<div class="tool-stage-head"><div class="tool-stage-title"><span class="live-dot" aria-hidden="true"></span><span>实时预览</span><span class="live-sub" id="liveSub">' + esc(liveSubText) + '</span></div><button type="button" class="tool-compare-btn" id="previewCompareBtn" hidden>看原图</button></div>' +
        '<div id="toolPreview" class="tool-preview"><div class="empty">' + (t.nofile ? '调整参数后在这里实时预览' : '选择图片后在这里实时预览') + '</div></div>' +
        '<div id="toolResult" class="tool-result"></div>' +
        (t.palette ? '<div id="paletteInfo" class="palette-info"></div>' : '') +
      '</section>' +
    '</div>';

    // 初始化默认值
    t.fields.forEach(function (f) {
      var el = $('#tf_' + f.name, root); if (!el) return;
      if (f.type === 'checkbox') el.checked = !!f.def;
      else el.value = f.def != null ? f.def : '';
    });
    if (t.palette) root.querySelector('.tool-actions').hidden = true;

    // 滑块与数字输入双向同步（支持鼠标拖动 / 手机触屏）
    $$('.field-range', root).forEach(function (rg) {
      var target = $('#' + rg.getAttribute('data-target'), root); if (!target) return;
      rg.addEventListener('input', function () {
        target.value = rg.value;
        target.dispatchEvent(new Event('input', { bubbles: true }));
      });
      target.addEventListener('input', function () { if (target.value !== '') rg.value = target.value; });
      target.addEventListener('change', function () { if (target.value !== '') rg.value = target.value; });
    });

    var mergeList = $('#mergeList', root);
    var fileInput = $('#toolFile', root);
    function setFiles(list) {
      Array.prototype.slice.call(list || []).forEach(function (f) {
        if (!/^image\//.test(f.type) && !/\.(png|jpe?g|gif|bmp|webp)$/i.test(f.name)) return;
        loadImageFile(f).then(function (obj) {
          if (t.multi) st.files.push(obj);
          else { st.files.forEach(function (x) { URL.revokeObjectURL(x.url); }); st.files = [obj]; if (t.id === 'crop') cropState = null; if (t.id === 'mosaic') mosaicState = null; }
          st.showOriginal = false;
          refreshFiles(); updatePreview();
        }).catch(function (err) { showMsg(err.message, 'err'); });
      });
      if (fileInput) fileInput.value = '';
    }
    if (fileInput) fileInput.addEventListener('change', function () { setFiles(fileInput.files); });
    if (!t.nofile && !t.palette && !t.multi) {
      var box = $('#toolFileBox', root);
      box.addEventListener('dragover', function (e) { e.preventDefault(); box.classList.add('is-drag'); });
      box.addEventListener('dragleave', function () { box.classList.remove('is-drag'); });
      box.addEventListener('drop', function (e) { e.preventDefault(); box.classList.remove('is-drag'); setFiles(e.dataTransfer.files); });
    }
    if (t.multi) {
      var clear = document.createElement('button'); clear.type = 'button'; clear.className = 'btn small ghost mt8'; clear.textContent = '清空已选图片';
      clear.addEventListener('click', function () { st.files.forEach(function (x) { URL.revokeObjectURL(x.url); }); st.files = []; st.showOriginal = false; refreshFiles(); updatePreview(); });
      root.querySelector('.tool-actions').appendChild(clear);
    }
    function refreshFiles(skipMergeList) {
      var el = $('#toolFileText', root);
      if (el) {
        if (!st.files.length) el.textContent = t.multi ? '选择至少 2 张图片（可多选/拖入）' : t.palette ? '选择一张图片开始取色' : '选择或拖入一张图片';
        else if (t.multi) el.textContent = '已选 ' + st.files.length + ' 张：' + st.files.map(function (f) { return f.name; }).join('、');
        else el.textContent = st.files[0].name + '（' + st.files[0].width + '×' + st.files[0].height + '，' + bytes(st.files[0].file.size) + '）';
      }
      if (t.multi && mergeList && !skipMergeList) renderMergeList();
      syncFieldState();
    }
    function renderMergeList() {
      if (!mergeList) return;
      mergeList.hidden = !st.files.length;
      mergeList.innerHTML = st.files.map(function (f, i) {
        return '<div class="merge-item" data-idx="' + i + '" title="按住拖动调整顺序"><span class="merge-item-idx">' + (i + 1) + '</span><img src="' + f.url + '" alt=""><span class="merge-item-name">' + esc(f.name) + '</span></div>';
      }).join('');
    }
    var previewBox = $('#toolPreview', root), previewCanvas = null, previewResultUrl = null;
    var cropUI = null, liveUI = null, mosaicUI = null, wmUI = null, paletteUI = null, liveTimer = null, liveRenderSeq = 0;
    function cropRatioValue() {
      var el = $('#tf_ratio', root), v = el ? el.value : 'free';
      if (!v || v === 'free') return null;
      var p = v.split(':'), r = Number(p[0]) / Number(p[1]);
      return isFinite(r) && r > 0 ? r : null;
    }
    function cropClampRect(rect, f) {
      f = f || st.files[0]; if (!f) return { x: 0, y: 0, w: 1, h: 1 };
      var w = clamp(num(rect.w, 1), 1, f.width), h = clamp(num(rect.h, 1), 1, f.height);
      var x = clamp(num(rect.x, 0), 0, f.width - w), y = clamp(num(rect.y, 0), 0, f.height - h);
      return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
    }
    function cropDefault(f) {
      var r = cropRatioValue(), cw, ch, x, y;
      if (r) {
        if (f.width / f.height > r) { ch = f.height; cw = Math.round(f.height * r); }
        else { cw = f.width; ch = Math.round(f.width / r); }
        var anchor = ($('#tf_anchor', root) || {}).value || 'center';
        if (anchor === 'left') { x = 0; y = (f.height - ch) / 2; }
        else if (anchor === 'right') { x = f.width - cw; y = (f.height - ch) / 2; }
        else if (anchor === 'top') { x = (f.width - cw) / 2; y = 0; }
        else if (anchor === 'bottom') { x = (f.width - cw) / 2; y = f.height - ch; }
        else { x = (f.width - cw) / 2; y = (f.height - ch) / 2; }
      } else {
        cw = Math.max(1, Math.round(f.width * 0.8)); ch = Math.max(1, Math.round(f.height * 0.8));
        x = Math.round((f.width - cw) / 2); y = Math.round((f.height - ch) / 2);
      }
      return cropClampRect({ x: x, y: y, w: cw, h: ch }, f);
    }
    function cropReadFields(f) {
      var x = clamp(num(($('#tf_x', root) || {}).value, 0), 0, f.width - 1);
      var y = clamp(num(($('#tf_y', root) || {}).value, 0), 0, f.height - 1);
      var w = num(($('#tf_w', root) || {}).value, 0), h = num(($('#tf_h', root) || {}).value, 0);
      if (w <= 0) w = f.width - x;
      if (h <= 0) h = f.height - y;
      return cropClampRect({ x: x, y: y, w: w, h: h }, f);
    }
    function cropWriteFields(c) {
      [['x', c.x], ['y', c.y], ['w', c.w], ['h', c.h]].forEach(function (pair) {
        var el = $('#tf_' + pair[0], root);
        if (el && Number(el.value) !== pair[1]) el.value = pair[1];
      });
    }
    function cropRenderOverlay() {
      if (!cropUI || !st.files.length || !cropState) return;
      var f = st.files[0], c = cropState, box = cropUI.box;
      box.style.left = (c.x / f.width * 100) + '%';
      box.style.top = (c.y / f.height * 100) + '%';
      box.style.width = (c.w / f.width * 100) + '%';
      box.style.height = (c.h / f.height * 100) + '%';
      if (cropUI.status) cropUI.status.textContent = ' · 选区 ' + c.w + '×' + c.h + ' px（起点 ' + c.x + ', ' + c.y + '）';
    }
    function cropApply(rect) {
      if (!st.files.length) return;
      cropState = cropClampRect(rect, st.files[0]);
      cropWriteFields(cropState);
      cropRenderOverlay();
    }
    function cropResizeFree(o, h, p, f, minS) {
      var l = o.x, t = o.y, r = o.x + o.w, b = o.y + o.h;
      if (h.indexOf('w') >= 0) l = clamp(p.x, 0, r - minS);
      if (h.indexOf('e') >= 0) r = clamp(p.x, l + minS, f.width);
      if (h.indexOf('n') >= 0) t = clamp(p.y, 0, b - minS);
      if (h.indexOf('s') >= 0) b = clamp(p.y, t + minS, f.height);
      return { x: l, y: t, w: r - l, h: b - t };
    }
    function cropResizeRatio(o, h, p, r, f, minS) {
      var l = o.x, t = o.y, right = o.x + o.w, b = o.y + o.h, cx = l + o.w / 2, cy = t + o.h / 2;
      var minR = Math.min(minS, f.width, f.height);
      if (h.length === 2) {
        var anchorLeft = h === 'nw' || h === 'sw', anchorTop = h === 'nw' || h === 'ne';
        var ax = anchorLeft ? right : l, ay = anchorTop ? b : t;
        var rawW = anchorLeft ? ax - p.x : p.x - ax, rawH = anchorTop ? ay - p.y : p.y - ay;
        var maxW = anchorLeft ? ax : f.width - ax, maxH = anchorTop ? ay : f.height - ay;
        var maxWR = Math.max(1, Math.min(maxW, maxH * r));
        var w = Math.max(1, Math.min(Math.max(rawW, rawH * r, Math.min(minR, maxWR)), maxWR));
        var h2 = w / r;
        return { x: anchorLeft ? ax - w : ax, y: anchorTop ? ay - h2 : ay, w: w, h: h2 };
      }
      if (h === 'e' || h === 'w') {
        var rawW2 = h === 'e' ? p.x - l : right - p.x;
        var maxW2 = h === 'e' ? f.width - l : right;
        var maxH2 = 2 * Math.min(cy, f.height - cy);
        var maxWR2 = Math.max(1, Math.min(maxW2, maxH2 * r));
        var w2 = Math.max(1, Math.min(Math.max(rawW2, Math.min(minR, maxWR2)), maxWR2));
        var h2b = w2 / r;
        return { x: h === 'e' ? l : right - w2, y: clamp(cy - h2b / 2, 0, Math.max(0, f.height - h2b)), w: w2, h: h2b };
      }
      var rawH3 = h === 's' ? p.y - t : b - p.y;
      var maxH3 = h === 's' ? f.height - t : b;
      var maxW3 = 2 * Math.min(cx, f.width - cx);
      var maxHR3 = Math.max(1, Math.min(maxH3, maxW3 / r));
      var h3 = Math.max(1, Math.min(Math.max(rawH3, Math.min(minR, maxHR3)), maxHR3));
      var w3 = h3 * r;
      return { x: clamp(cx - w3 / 2, 0, Math.max(0, f.width - w3)), y: h === 's' ? t : b - h3, w: w3, h: h3 };
    }
    function cropSetupStage(stage, canvas, f) {
      var box = document.createElement('div'); box.className = 'crop-box';
      ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].forEach(function (h) {
        var handle = document.createElement('span');
        handle.className = 'crop-h ' + h; handle.setAttribute('data-h', h);
        box.appendChild(handle);
      });
      stage.appendChild(box);
      cropUI = { stage: stage, box: box, canvas: canvas, status: $('#cropStatus', root) };
      var drag = null;
      function pos(e) {
        var r = canvas.getBoundingClientRect();
        return { x: clamp((e.clientX - r.left) * (f.width / r.width), 0, f.width), y: clamp((e.clientY - r.top) * (f.height / r.height), 0, f.height) };
      }
      stage.addEventListener('pointerdown', function (e) {
        if (e.button != null && e.button !== 0) return;
        var handle = e.target && e.target.getAttribute ? e.target.getAttribute('data-h') : null;
        var inside = !!(e.target && e.target.closest && e.target.closest('.crop-box'));
        e.preventDefault();
        drag = {
          type: handle ? 'resize' : inside ? 'move' : 'draw', handle: handle, p0: pos(e),
          orig: { x: cropState.x, y: cropState.y, w: cropState.w, h: cropState.h },
          ratio: cropRatioValue(), pid: e.pointerId
        };
        try { stage.setPointerCapture(e.pointerId); } catch (err) {}
      });
      stage.addEventListener('pointermove', function (e) {
        if (!drag) return;
        e.preventDefault();
        var p = pos(e), o = drag.orig, minS = Math.min(8, f.width, f.height), r;
        if (drag.type === 'move') {
          r = { x: clamp(o.x + (p.x - drag.p0.x), 0, f.width - o.w), y: clamp(o.y + (p.y - drag.p0.y), 0, f.height - o.h), w: o.w, h: o.h };
        } else if (drag.type === 'draw') {
          var dx = p.x - drag.p0.x, dy = p.y - drag.p0.y, sxn = dx < 0 ? -1 : 1, syn = dy < 0 ? -1 : 1;
          var maxW = sxn > 0 ? f.width - drag.p0.x : drag.p0.x, maxH = syn > 0 ? f.height - drag.p0.y : drag.p0.y;
          var w, h;
          if (drag.ratio) {
            var maxWR = Math.max(1, Math.min(maxW, maxH * drag.ratio));
            var want = Math.max(Math.abs(dx), Math.abs(dy) * drag.ratio, Math.min(minS, maxWR));
            w = Math.max(1, Math.min(want, maxWR)); h = w / drag.ratio;
          } else {
            w = Math.max(1, Math.min(Math.max(minS, Math.abs(dx)), Math.max(1, maxW)));
            h = Math.max(1, Math.min(Math.max(minS, Math.abs(dy)), Math.max(1, maxH)));
          }
          r = { x: sxn > 0 ? drag.p0.x : drag.p0.x - w, y: syn > 0 ? drag.p0.y : drag.p0.y - h, w: w, h: h };
        } else if (drag.ratio) {
          r = cropResizeRatio(o, drag.handle, p, drag.ratio, f, minS);
        } else {
          r = cropResizeFree(o, drag.handle, p, f, minS);
        }
        cropApply(r);
      });
      function endDrag() {
        if (!drag) return;
        try { stage.releasePointerCapture(drag.pid); } catch (err) {}
        drag = null;
      }
      stage.addEventListener('pointerup', endDrag);
      stage.addEventListener('pointercancel', endDrag);
    }
    function clearPreviewResultUrl() {
      if (previewResultUrl) { URL.revokeObjectURL(previewResultUrl); previewResultUrl = null; }
    }
    var compareBtn = $('#previewCompareBtn', root);
    function updateCompareButton() {
      if (!compareBtn) return;
      var can = st.files.length === 1 && !t.nofile && t.id !== 'crop' && t.id !== 'palette' && t.id !== 'merge' && !previewResultUrl;
      compareBtn.hidden = !can;
      compareBtn.textContent = st.showOriginal ? '看效果' : '看原图';
    }
    if (compareBtn) compareBtn.addEventListener('click', function () {
      st.showOriginal = !st.showOriginal;
      updateCompareButton();
      renderLiveNow();
    });

    function createRectBox(extraCls) {
      var box = document.createElement('div'); box.className = 'crop-box' + (extraCls ? ' ' + extraCls : '');
      ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].forEach(function (h) {
        var handle = document.createElement('span'); handle.className = 'crop-h ' + h; handle.setAttribute('data-h', h); box.appendChild(handle);
      });
      return box;
    }

    function renderCropView() {
      var f = st.files[0], sc = Math.min(1, 760 / f.width, 520 / f.height);
      var cw = Math.max(1, Math.round(f.width * sc)), ch = Math.max(1, Math.round(f.height * sc));
      var c = makeCanvas(cw, ch), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(f.img, 0, 0, cw, ch);
      previewBox.innerHTML = '';
      var stage = document.createElement('div'); stage.className = 'crop-stage'; stage.appendChild(c); previewBox.appendChild(stage);
      var cap = document.createElement('div'); cap.className = 'tool-preview-cap small muted mt8';
      var badge = document.createElement('span'); badge.className = 'tool-preview-badge'; badge.textContent = '实时预览'; cap.appendChild(badge);
      cap.appendChild(document.createTextNode(f.name + ' · ' + f.width + '×' + f.height));
      var status = document.createElement('span'); status.id = 'cropStatus'; cap.appendChild(status);
      previewBox.appendChild(cap);
      if (!cropState) cropState = cropDefault(f);
      cropSetupStage(stage, c, f);
      cropApply(cropState);
      previewCanvas = c;
    }

    function mosaicClampRect(rect, f) {
      f = f || st.files[0]; if (!f) return { x: 0, y: 0, w: 1, h: 1 };
      var w = clamp(num(rect.w, 1), 1, f.width), h = clamp(num(rect.h, 1), 1, f.height);
      var x = clamp(num(rect.x, 0), 0, f.width - w), y = clamp(num(rect.y, 0), 0, f.height - h);
      return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
    }
    function mosaicDefault(f) {
      var w = Math.max(1, Math.round(f.width * 0.4)), h = Math.max(1, Math.round(f.height * 0.4));
      return mosaicClampRect({ x: (f.width - w) / 2, y: (f.height - h) / 2, w: w, h: h }, f);
    }
    function mosaicReadFields(f) {
      var x = clamp(num(($('#tf_x', root) || {}).value, 0), 0, f.width - 1);
      var y = clamp(num(($('#tf_y', root) || {}).value, 0), 0, f.height - 1);
      var w = num(($('#tf_w', root) || {}).value, 0), h = num(($('#tf_h', root) || {}).value, 0);
      if (w <= 0) w = f.width - x; if (h <= 0) h = f.height - y;
      return mosaicClampRect({ x: x, y: y, w: w, h: h }, f);
    }
    function mosaicWriteFields(c) {
      [['x', c.x], ['y', c.y], ['w', c.w], ['h', c.h]].forEach(function (pair) {
        var el = $('#tf_' + pair[0], root); if (el && Number(el.value) !== pair[1]) el.value = pair[1];
      });
    }
    function mosaicRenderOverlay(p) {
      if (!mosaicUI || !st.files.length || !mosaicState) return;
      var f = st.files[0], box = mosaicUI.box;
      if (p && p.area === 'all') { box.style.display = 'none'; return; }
      box.style.display = '';
      box.style.left = (mosaicState.x / f.width * 100) + '%';
      box.style.top = (mosaicState.y / f.height * 100) + '%';
      box.style.width = (mosaicState.w / f.width * 100) + '%';
      box.style.height = (mosaicState.h / f.height * 100) + '%';
    }
    function bindMosaicStage(stage, canvas, box, f) {
      var drag = null;
      function pos(e) { var r = canvas.getBoundingClientRect(); return { x: clamp((e.clientX - r.left) * (f.width / r.width), 0, f.width), y: clamp((e.clientY - r.top) * (f.height / r.height), 0, f.height) }; }
      stage.addEventListener('pointerdown', function (e) {
        if (e.button != null && e.button !== 0) return;
        if (!st.files.length || !mosaicState) return;
        if (($('#tf_area', root) || {}).value === 'all') return;
        var handle = e.target && e.target.getAttribute ? e.target.getAttribute('data-h') : null;
        var inside = !!(e.target && e.target.closest && e.target.closest('.crop-box'));
        e.preventDefault();
        drag = { type: handle ? 'resize' : inside ? 'move' : 'draw', handle: handle, p0: pos(e), orig: { x: mosaicState.x, y: mosaicState.y, w: mosaicState.w, h: mosaicState.h }, pid: e.pointerId };
        try { stage.setPointerCapture(e.pointerId); } catch (err) {}
      });
      stage.addEventListener('pointermove', function (e) {
        if (!drag) return; e.preventDefault();
        var p = pos(e), o = drag.orig, minS = Math.min(8, f.width, f.height), r;
        if (drag.type === 'move') r = { x: clamp(o.x + (p.x - drag.p0.x), 0, f.width - o.w), y: clamp(o.y + (p.y - drag.p0.y), 0, f.height - o.h), w: o.w, h: o.h };
        else if (drag.type === 'draw') {
          var dx = p.x - drag.p0.x, dy = p.y - drag.p0.y, sxn = dx < 0 ? -1 : 1, syn = dy < 0 ? -1 : 1;
          var maxW = sxn > 0 ? f.width - drag.p0.x : drag.p0.x, maxH = syn > 0 ? f.height - drag.p0.y : drag.p0.y;
          var w = Math.max(1, Math.min(Math.max(minS, Math.abs(dx)), Math.max(1, maxW))), h = Math.max(1, Math.min(Math.max(minS, Math.abs(dy)), Math.max(1, maxH)));
          r = { x: sxn > 0 ? drag.p0.x : drag.p0.x - w, y: syn > 0 ? drag.p0.y : drag.p0.y - h, w: w, h: h };
        } else r = cropResizeFree(o, drag.handle, p, f, minS);
        mosaicState = mosaicClampRect(r, f);
        mosaicWriteFields(mosaicState);
        mosaicRenderOverlay(collectParams());
        scheduleLive(false);
      });
      function endDrag() { if (!drag) return; try { stage.releasePointerCapture(drag.pid); } catch (err) {} drag = null; }
      stage.addEventListener('pointerup', endDrag);
      stage.addEventListener('pointercancel', endDrag);
    }

    function writeResizeFields(f, w, h) {
      var dims = computeResizeDims(f.width, f.height, { mode: 'pixel', width: w, height: h, upscale: !!($('#tf_upscale', root) || {}).checked });
      var wEl = $('#tf_width', root), hEl = $('#tf_height', root), pEl = $('#tf_percent', root), mEl = $('#tf_mode', root);
      if (mEl && mEl.value !== 'pixel') mEl.value = 'pixel';
      if (wEl) wEl.value = dims.w;
      if (hEl) hEl.value = dims.h;
      if (pEl && f.width) pEl.value = Math.round(dims.w / f.width * 100);
      syncRangesFor(['mode', 'width', 'height', 'percent', 'upscale']);
      return dims;
    }
    function bindResizeStage(stage, canvas, box) {
      var drag = null;
      stage.addEventListener('pointerdown', function (e) {
        if (e.button != null && e.button !== 0) return;
        if (!st.files.length) return;
        var handle = e.target && e.target.getAttribute ? e.target.getAttribute('data-h') : null;
        var inside = !!(e.target && e.target.closest && e.target.closest('.crop-box.is-resize'));
        if (!handle && !inside) return;
        var f = st.files[0], d = computeResizeDims(f.width, f.height, collectParams());
        var rect = stage.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        e.preventDefault();
        drag = {
          pid: e.pointerId, handle: handle || '', inside: !handle,
          x0: e.clientX, y0: e.clientY, w0: d.w, h0: d.h,
          scaleX: d.w / rect.width, scaleY: d.h / rect.height,
          ratio: f.width / Math.max(1, f.height), f: f
        };
        try { stage.setPointerCapture(e.pointerId); } catch (err) {}
      });
      stage.addEventListener('pointermove', function (e) {
        if (!drag || e.pointerId !== drag.pid) return;
        e.preventDefault();
        var f = drag.f, dx = (e.clientX - drag.x0) * drag.scaleX, dy = (e.clientY - drag.y0) * drag.scaleY;
        var h = drag.handle, delta = dx;
        if (!drag.inside) {
          if (h === 'n' || h === 's') delta = (h === 's' ? 1 : -1) * dy * drag.ratio;
          else if (h.indexOf('e') >= 0) delta = dx;
          else if (h.indexOf('w') >= 0) delta = -dx;
        }
        var up = !!($('#tf_upscale', root) || {}).checked;
        var maxW = Math.max(1, Math.round(f.width * (up ? 2 : 1)));
        var minW = Math.min(10, maxW);
        var nw = clamp(Math.round(drag.w0 + delta), minW, maxW);
        var nh = Math.max(1, Math.round(nw / drag.ratio));
        var dims = writeResizeFields(f, nw, nh);
        scheduleLive(false);
      });
      function endDrag(e) {
        if (!drag || (e && e.pointerId !== drag.pid)) return;
        try { stage.releasePointerCapture(drag.pid); } catch (err) {}
        drag = null;
      }
      stage.addEventListener('pointerup', endDrag);
      stage.addEventListener('pointercancel', endDrag);
    }

    function wmRenderOverlay(f, p) {
      if (!wmUI || !wmUI.box) return;
      var box = wmUI.box;
      if (!f) { box.style.display = 'none'; return; }
      var m = watermarkMetrics(f.width, f.height, p, st);
      if (!m) { box.style.display = 'none'; return; }
      box.style.display = '';
      box.style.left = (m.dx / f.width * 100) + '%';
      box.style.top = (m.dy / f.height * 100) + '%';
      box.style.width = (m.tw / f.width * 100) + '%';
      box.style.height = (m.th / f.height * 100) + '%';
    }
    function bindWatermarkStage(stage, canvas, box) {
      var drag = null;
      function pos(e) { var f = st.files[0], r = canvas.getBoundingClientRect(); return { x: clamp((e.clientX - r.left) * (f.width / r.width), 0, f.width), y: clamp((e.clientY - r.top) * (f.height / r.height), 0, f.height) }; }
      function setFreePosition(f, left, top) {
        var sel = $('#tf_position', root); if (sel && sel.value !== 'free') sel.value = 'free';
        var wxEl = $('#tf_wx', root), wyEl = $('#tf_wy', root);
        // 旧站 free 坐标保存的是水印左上角百分比
        if (wxEl) wxEl.value = Math.round(clamp(left / f.width * 100, 0, 100) * 10) / 10;
        if (wyEl) wyEl.value = Math.round(clamp(top / f.height * 100, 0, 100) * 10) / 10;
        syncRangesFor(['wx', 'wy', 'position']);
      }
      stage.addEventListener('pointerdown', function (e) {
        if (e.button != null && e.button !== 0) return;
        if (!st.files.length) return;
        var f = st.files[0], p = collectParams(), m = watermarkMetrics(f.width, f.height, p, st);
        if (!m) return;
        e.preventDefault();
        var pt = pos(e), inside = !!(e.target && e.target.closest && e.target.closest('.wm-box'));
        var left, top;
        if (inside) { left = m.dx; top = m.dy; }
        else { left = pt.x; top = pt.y; setFreePosition(f, left, top); wmRenderOverlay(f, collectParams()); scheduleLive(false); }
        drag = { left: left, top: top, p0: pt, pid: e.pointerId };
        try { stage.setPointerCapture(e.pointerId); } catch (err) {}
      });
      stage.addEventListener('pointermove', function (e) {
        if (!drag) return; e.preventDefault();
        var f = st.files[0]; if (!f) return;
        var pt = pos(e), left = drag.left + (pt.x - drag.p0.x), top = drag.top + (pt.y - drag.p0.y);
        setFreePosition(f, left, top);
        wmRenderOverlay(f, collectParams());
        scheduleLive(false);
      });
      function endDrag() { if (!drag) return; try { stage.releasePointerCapture(drag.pid); } catch (err) {} drag = null; }
      stage.addEventListener('pointerup', endDrag);
      stage.addEventListener('pointercancel', endDrag);
    }

    function buildLiveShell() {
      previewBox.innerHTML = '';
      var stage = document.createElement('div'); stage.className = 'live-stage';
      var c = makeCanvas(1, 1); stage.appendChild(c); previewBox.appendChild(stage);
      var cap = document.createElement('div'); cap.className = 'tool-preview-cap small muted mt8'; previewBox.appendChild(cap);
      liveUI = { stage: stage, canvas: c, cap: cap, overlay: null };
      cropUI = null; mosaicUI = null; wmUI = null; paletteUI = null;
      if (t.id === 'resize' && st.files.length) {
        stage.classList.add('is-resize-stage');
        var rbox = createRectBox('is-resize');
        stage.appendChild(rbox);
        bindResizeStage(stage, c, rbox);
      } else if (t.id === 'mosaic' && st.files.length) {
        var mbox = createRectBox('is-region'); stage.appendChild(mbox);
        mosaicUI = { stage: stage, box: mbox, canvas: c };
        bindMosaicStage(stage, c, mbox, st.files[0]);
      } else if (t.id === 'watermark') {
        var wb = document.createElement('div'); wb.className = 'wm-box'; stage.appendChild(wb);
        wmUI = { stage: stage, box: wb, canvas: c };
        bindWatermarkStage(stage, c, wb);
      }
    }

    async function renderLiveNow() {
      if (t.id === 'crop' || t.palette) return;
      var f = st.files[0], seq = ++liveRenderSeq;
      if (!t.nofile && !st.files.length) { clearPreviewResultUrl(); previewBox.innerHTML = '<div class="empty">选择图片后在这里实时预览</div>'; previewCanvas = null; liveUI = null; updateCompareButton(); return; }
      if (t.id === 'mosaic' && f && !mosaicState) {
        var xEl = $('#tf_x', root), yEl = $('#tf_y', root), wEl = $('#tf_w', root), hEl = $('#tf_h', root);
        var allZero = xEl && yEl && wEl && hEl && num(xEl.value, 0) === 0 && num(yEl.value, 0) === 0 && num(wEl.value, 0) === 0 && num(hEl.value, 0) === 0;
        mosaicState = allZero ? mosaicDefault(f) : mosaicReadFields(f);
        mosaicWriteFields(mosaicState);
      }
      var p = collectParams();
      var built;
      try { built = LIVE_BUILD[t.id] ? await LIVE_BUILD[t.id](st, p) : null; }
      catch (err) { built = { empty: (err && err.message) || '无法实时预览' }; }
      if (seq !== liveRenderSeq) return;
      if (!built) { clearPreviewResultUrl(); previewBox.innerHTML = '<div class="empty">选择图片后在这里实时预览</div>'; previewCanvas = null; liveUI = null; updateCompareButton(); return; }
      if (built.empty) { clearPreviewResultUrl(); previewBox.innerHTML = '<div class="empty">' + esc(built.empty) + '</div>'; previewCanvas = null; liveUI = null; updateCompareButton(); return; }
      if (!liveUI || !liveUI.stage.isConnected || !previewBox.contains(liveUI.stage)) {
        clearPreviewResultUrl();
        buildLiveShell();
      }
      var c = liveUI.canvas;
      if (c.width !== built.w || c.height !== built.h) { c.width = built.w; c.height = built.h; }
      var ctx = c.getContext('2d'); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, built.w, built.h);
      if (st.showOriginal && f && t.id !== 'merge') {
        var sc = Math.min(built.w / f.width, built.h / f.height), dw = f.width * sc, dh = f.height * sc;
        ctx.imageSmoothingQuality = 'high'; ctx.drawImage(f.img, (built.w - dw) / 2, (built.h - dh) / 2, dw, dh);
      } else built.paint(ctx, built.w, built.h);
      previewCanvas = c;
      var cap = liveUI.cap; cap.innerHTML = '';
      var badge = document.createElement('span'); badge.className = 'tool-preview-badge'; badge.textContent = '实时预览';
      var txt = document.createElement('span'); txt.textContent = built.cap;
      cap.appendChild(badge); cap.appendChild(txt);
      if (t.id === 'mosaic') mosaicRenderOverlay(p);
      if (t.id === 'watermark') wmRenderOverlay(f, p);
      updateCompareButton();
    }
    var LIVE_HEAVY = { adjust: 1, emboss: 1, edge: 1, sketch: 1, dither: 1, duotone: 1, woodcut: 1, aged: 1, noise: 1, barcode: 1 };
    function scheduleLive(resetCompare) {
      if (resetCompare !== false && st.showOriginal) { st.showOriginal = false; updateCompareButton(); }
      if (liveTimer) clearTimeout(liveTimer);
      var delay = t.id === 'targetsize' ? 180 : LIVE_HEAVY[t.id] ? 100 : 30;
      liveTimer = setTimeout(function () { liveTimer = null; renderLiveNow(); }, delay);
    }
    var paletteRenderView = null;
    function updatePreview() {
      liveRenderSeq++;
      if (liveTimer) { clearTimeout(liveTimer); liveTimer = null; }
      clearPreviewResultUrl();
      st.showOriginal = false;
      cropUI = null; liveUI = null; mosaicUI = null; wmUI = null; paletteUI = null; previewCanvas = null;
      if (!t.nofile && !st.files.length) { previewBox.innerHTML = '<div class="empty">' + (t.nofile ? '调整参数后在这里实时预览' : '选择图片后在这里实时预览') + '</div>'; updateCompareButton(); return; }
      if (t.id === 'crop') { renderCropView(); updateCompareButton(); return; }
      if (t.palette) { if (paletteRenderView) paletteRenderView(); updateCompareButton(); return; }
      renderLiveNow();
    }
    function showResultPreview(results) {
      liveRenderSeq++;
      if (liveTimer) { clearTimeout(liveTimer); liveTimer = null; }
      clearPreviewResultUrl();
      if (!results || results.length !== 1) return;
      var r = results[0];
      if (!/^image\/(png|jpeg|webp|gif|bmp)/.test(r.blob.type)) return;
      var url = URL.createObjectURL(r.blob); previewResultUrl = url;
      previewBox.innerHTML = ''; liveUI = null; cropUI = null; mosaicUI = null; wmUI = null; paletteUI = null;
      var img = document.createElement('img');
      img.src = url; img.alt = r.name; img.className = 'tool-preview-result';
      previewBox.appendChild(img);
      var cap = document.createElement('div'); cap.className = 'tool-preview-cap small muted mt8';
      var badge = document.createElement('span'); badge.className = 'tool-preview-badge'; badge.textContent = '处理结果';
      var name = document.createElement('span'); name.textContent = r.name;
      var meta = document.createElement('span'); meta.className = 'tool-preview-meta';
      cap.appendChild(badge); cap.appendChild(name); cap.appendChild(meta);
      if (!t.nofile && st.files.length) {
        var back = document.createElement('button'); back.type = 'button'; back.className = 'tool-preview-toggle';
        back.textContent = '继续编辑';
        back.addEventListener('click', function () { updatePreview(); });
        cap.appendChild(back);
      }
      previewBox.appendChild(cap);
      function fillMeta() { if (img.naturalWidth) meta.textContent = ' · ' + img.naturalWidth + '×' + img.naturalHeight; }
      if (img.complete) fillMeta(); else img.addEventListener('load', fillMeta);
      previewCanvas = null;
      updateCompareButton();
    }
    var copyText;
    if (t.palette) {
      var picked = [];
      function paletteSample(e, c, f) {
        var rect = c.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        var px = Math.floor(clamp(e.clientX - rect.left, 0, rect.width - 1) * (c.width / rect.width));
        var py = Math.floor(clamp(e.clientY - rect.top, 0, rect.height - 1) * (c.height / rect.height));
        var fx = clamp(Math.floor(px * f.width / c.width), 0, f.width - 1), fy = clamp(Math.floor(py * f.height / c.height), 0, f.height - 1);
        var tmp = makeCanvas(1, 1), tx = tmp.getContext('2d'); tx.drawImage(f.img, fx, fy, 1, 1, 0, 0, 1, 1);
        var d = tx.getImageData(0, 0, 1, 1).data.slice();
        var r = d[0], g = d[1], b = d[2], a = d[3] / 255;
        var wr = Math.round(r * a + 255 * (1 - a)), wg = Math.round(g * a + 255 * (1 - a)), wb = Math.round(b * a + 255 * (1 - a));
        var kr = Math.round(r * a), kg = Math.round(g * a), kb = Math.round(b * a);
        var hex = rgbToHex(r, g, b), hsl = rgbToHsl(r, g, b);
        return { hex: hex, rgb: r + ',' + g + ',' + b, hsl: hsl[0] + '°, ' + hsl[1] + '%, ' + hsl[2] + '%', x: fx, y: fy, alpha: d[3], white: rgbToHex(wr, wg, wb), black: rgbToHex(kr, kg, kb) };
      }
      function renderPaletteInfo(item) {
        var info = $('#paletteInfo', root); if (!info) return;
        var html = '<div class="palette-now"><span class="swatch" style="background:' + item.hex + '"></span><div><strong>' + item.hex + '</strong><div class="small muted">坐标 (' + item.x + ', ' + item.y + ') · RGB ' + item.rgb + ' · HSL ' + item.hsl + ' · Alpha ' + (item.alpha / 255).toFixed(2) + '</div>' + (item.alpha < 255 ? '<div class="small muted">不透明参考：叠白 ' + item.white + ' · 叠黑 ' + item.black + '</div>' : '') + '</div><button type="button" class="btn small secondary" data-copy="' + item.hex + '">复制 HEX</button></div>';
        if (picked.length > 1) html += '<div class="palette-history"><span class="small muted">最近取色：</span>' + picked.slice(0, 12).map(function (it) { return '<button type="button" class="swatch-btn" title="' + it.hex + '" data-copy="' + it.hex + '" style="background:' + it.hex + '"></button>'; }).join('') + '</div>';
        info.innerHTML = html;
        info.onclick = async function (ev) {
          var btn = ev.target.closest('[data-copy]'); if (!btn) return;
          var ok = await copyText(btn.getAttribute('data-copy')); showMsg(ok ? '已复制 ' + btn.getAttribute('data-copy') : '复制失败', ok ? 'ok' : 'err');
        };
      }
      paletteRenderView = function () {
        var f = st.files[0]; if (!f) return;
        var sc = Math.min(1, 760 / f.width, 520 / f.height);
        var cw = Math.max(1, Math.round(f.width * sc)), ch = Math.max(1, Math.round(f.height * sc));
        var c = makeCanvas(cw, ch), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(f.img, 0, 0, cw, ch);
        previewBox.innerHTML = '';
        var stage = document.createElement('div'); stage.className = 'palette-stage';
        c.className = 'palette-canvas'; c.style.cursor = 'crosshair';
        var pin = document.createElement('span'); pin.className = 'palette-pin'; pin.setAttribute('aria-hidden', 'true');
        stage.appendChild(c); stage.appendChild(pin); previewBox.appendChild(stage);
        var info = $('#paletteInfo', root); info.innerHTML = '<p class="small muted">点击或按住拖动图片取色，松手记录当前颜色。</p>';
        paletteUI = { stage: stage, canvas: c, pin: pin };
        previewCanvas = c;
        var drag = null, lastItem = null;
        function updateFromEvent(e) {
          var item = paletteSample(e, c, f); if (!item) return;
          lastItem = item;
          pin.style.left = (item.x / f.width * 100) + '%';
          pin.style.top = (item.y / f.height * 100) + '%';
          pin.classList.add('is-on');
          renderPaletteInfo(item);
        }
        c.addEventListener('pointerdown', function (e) {
          if (e.button != null && e.button !== 0) return;
          e.preventDefault();
          drag = { pid: e.pointerId };
          try { c.setPointerCapture(e.pointerId); } catch (err) {}
          updateFromEvent(e);
        });
        c.addEventListener('pointermove', function (e) { if (!drag) return; e.preventDefault(); updateFromEvent(e); });
        function endSample(e) {
          if (!drag) return; drag = null;
          try { c.releasePointerCapture(e.pointerId); } catch (err) {}
          var item = paletteSample(e, c, f) || lastItem; if (!item) return;
          lastItem = item; picked.unshift(item); renderPaletteInfo(item);
        }
        c.addEventListener('pointerup', endSample);
        c.addEventListener('pointercancel', function (e) { if (!drag) return; drag = null; try { c.releasePointerCapture(e.pointerId); } catch (err) {} });
      };
      copyText = function (txt) {
        if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(txt).then(function () { return true; }).catch(function () { return false; });
        var ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select(); var ok = document.execCommand('copy'); document.body.removeChild(ta); return Promise.resolve(ok);
      };
    }
    function showMsg(text, type) { var el = $('#toolMsg', root); el.innerHTML = text ? '<div class="notice ' + (type === 'err' ? 'err' : type === 'ok' ? 'ok' : 'warn') + '">' + esc(text) + '</div>' : ''; }
    function collectParams() {
      var p = {};
      t.fields.forEach(function (f) {
        var el = $('#tf_' + f.name, root); if (!el) return;
        if (f.type === 'checkbox') p[f.name] = !!el.checked;
        else if (f.type === 'number') p[f.name] = num(el.value, f.def);
        else p[f.name] = el.value;
      });
      return p;
    }
    function setFieldDisabled(name, disabled) {
      var el = $('#tf_' + name, root); if (!el) return;
      el.disabled = !!disabled;
      var rg = $('.field-range[data-target="tf_' + name + '"]', root);
      if (rg) rg.disabled = !!disabled;
      var field = el.closest ? el.closest('.field') : null;
      if (field) field.classList.toggle('is-disabled', !!disabled);
    }
    function syncFieldState() {
      if (t.id === 'compress') {
        var cf = st.files[0], isPng = !!(cf && cf.file.type === 'image/png');
        setFieldDisabled('quality', isPng);
        // PNG 压缩级别由本地 fflate 编码器实际执行，只对 PNG 输入生效
        setFieldDisabled('png_level', !isPng);
      } else if (t.id === 'convert') {
        var fmt = ($('#tf_format', root) || {}).value || 'jpg';
        setFieldDisabled('quality', fmt === 'png');
        setFieldDisabled('bg', fmt !== 'jpg');
      } else if (t.id === 'exif') {
        var ef = st.files[0];
        setFieldDisabled('quality', !!(ef && ef.file.type === 'image/png'));
      } else if (t.id === 'bgfill') {
        var bf = ($('#tf_format', root) || {}).value || 'jpg';
        setFieldDisabled('quality', bf === 'png');
      } else if (t.id === 'round') {
        var bm = ($('#tf_bgmode', root) || {}).value || 'transparent';
        setFieldDisabled('bg', bm !== 'color');
      }
    }
    function syncRangesFor(names) {
      (names || []).forEach(function (name) {
        var target = $('#tf_' + name, root), rg = $('.field-range[data-target="tf_' + name + '"]', root);
        if (target && rg && target.value !== '') rg.value = target.value;
      });
    }
    var wmInput = $('#tf_wm_file', root);
    if (wmInput && t.id === 'watermark') {
      wmInput.addEventListener('change', function () {
        var file = wmInput.files && wmInput.files[0] ? wmInput.files[0] : null;
        st.wmFile = file;
        if (st.wmImg && st.wmImg.url) { URL.revokeObjectURL(st.wmImg.url); st.wmImg = null; }
        if (!file) { scheduleLive(false); return; }
        loadImageFile(file).then(function (obj) {
          if (st.wmFile !== file) { URL.revokeObjectURL(obj.url); return; }
          st.wmImg = obj; scheduleLive(false);
        }).catch(function (err) { showMsg(err.message, 'err'); scheduleLive(false); });
      });
    }
    if (t.id === 'crop') {
      var cropRatioEl = $('#tf_ratio', root), cropAnchorEl = $('#tf_anchor', root);
      if (cropRatioEl) cropRatioEl.addEventListener('change', function () {
        if (!st.files.length) return;
        if (cropRatioValue() || !cropState) cropState = cropDefault(st.files[0]);
        updatePreview();
      });
      if (cropAnchorEl) cropAnchorEl.addEventListener('change', function () {
        if (!st.files.length || !cropRatioValue()) return;
        cropState = cropDefault(st.files[0]);
        updatePreview();
      });
      ['x', 'y', 'w', 'h'].forEach(function (name) {
        var el = $('#tf_' + name, root); if (!el) return;
        el.addEventListener('change', function () {
          if (!st.files.length) return;
          cropState = cropReadFields(st.files[0]);
          updatePreview();
        });
      });
    }
    // 参数变化即改即看：实时预览 + 拖动控件
    var toolForm = $('#toolForm', root);
    function onFormParamChange(e) {
      var target = e.target;
      if (!target || !target.id || target.id.indexOf('tf_') !== 0) return;
      if (t.id === 'crop' || t.palette) return;
      if (t.id === 'mosaic' && st.files.length && (target.name === 'x' || target.name === 'y' || target.name === 'w' || target.name === 'h')) {
        mosaicState = mosaicReadFields(st.files[0]);
        if (mosaicUI) mosaicRenderOverlay(collectParams());
      }
      syncFieldState();
      scheduleLive(true);
    }
    if (toolForm && t.id !== 'crop' && t.id !== 'palette') {
      toolForm.addEventListener('input', onFormParamChange);
      toolForm.addEventListener('change', onFormParamChange);
    }
    // 拼长图：拖动缩略图调整顺序（鼠标 / 触屏）
    if (t.multi && mergeList) {
      var mDrag = null;
      mergeList.addEventListener('pointerdown', function (e) {
        var item = e.target && e.target.closest ? e.target.closest('.merge-item') : null;
        if (!item || (e.button != null && e.button !== 0)) return;
        e.preventDefault();
        mDrag = { el: item, pid: e.pointerId };
        item.classList.add('is-dragging');
        try { item.setPointerCapture(e.pointerId); } catch (err) {}
      });
      mergeList.addEventListener('pointermove', function (e) {
        if (!mDrag || e.pointerId !== mDrag.pid) return;
        e.preventDefault();
        var el = mDrag.el, kids = Array.prototype.slice.call(mergeList.children).filter(function (x) { return x !== el; });
        var target = null, best = null, bestD = 1e9;
        kids.forEach(function (k) {
          var r = k.getBoundingClientRect();
          var dx = Math.max(r.left - e.clientX, 0, e.clientX - r.right), dy = Math.max(r.top - e.clientY, 0, e.clientY - r.bottom);
          var d = dx * dx + dy * dy;
          if (d < bestD) { bestD = d; best = k; if (d === 0) target = k; }
        });
        if (!target && best && bestD <= 3600) target = best;
        if (!target) return;
        var from = Array.prototype.indexOf.call(mergeList.children, el), to = Array.prototype.indexOf.call(mergeList.children, target);
        if (from === to) return;
        var sib = from < to ? target.nextSibling : target;
        if (sib === el) return;
        mergeList.insertBefore(el, sib);
        var moved = st.files.splice(from, 1)[0]; st.files.splice(to, 0, moved);
        Array.prototype.forEach.call(mergeList.children, function (ch, i) { var b = ch.querySelector('.merge-item-idx'); if (b) b.textContent = i + 1; });
        refreshFiles(true);
        scheduleLive(false);
      });
      function endMergeDrag(e) {
        if (!mDrag) return;
        try { mDrag.el.releasePointerCapture(mDrag.pid); } catch (err) {}
        mDrag.el.classList.remove('is-dragging'); mDrag = null;
      }
      mergeList.addEventListener('pointerup', endMergeDrag);
      mergeList.addEventListener('pointercancel', endMergeDrag);
    }

    async function run() {
      if (t.palette) return;
      var btn = $('#toolRun', root), original = btn.textContent;
      if (!t.nofile && !st.files.length) { showMsg(t.multi ? '请先选择至少 2 张图片' : '请先选择一张图片', 'err'); return; }
      if (t.multi && st.files.length < 2) { showMsg('拼图至少需要选择 2 张图片', 'err'); return; }
      btn.disabled = true; btn.textContent = '正在处理…'; showMsg('');
      updatePreview();
      var resultBox = $('#toolResult', root); resultBox.innerHTML = '<div class="empty">正在浏览器本地处理，图片不会上传…</div>';
      await new Promise(function (r) { setTimeout(r, 30); });
      try {
        var p = collectParams(), results = await RUNNERS[t.id](st, p);
        st.results = results;
        renderResults(results);
        showResultPreview(results);
        showMsg('处理完成' + (results.length > 1 ? '，共 ' + results.length + ' 个文件' : ''), 'ok');
      } catch (err) {
        st.results = []; resultBox.innerHTML = '';
        showMsg((err && err.message) || '处理失败', 'err');
      } finally { btn.disabled = false; btn.textContent = original; }
    }
    function downloadBlob(blob, name) {
      var url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 15000);
    }
    function renderResults(results) {
      var box = $('#toolResult', root);
      var html = '<div class="result-list">';
      results.forEach(function (r, i) {
        var isImg = /^image\/(png|jpeg|webp|gif|bmp)/.test(r.blob.type) && r.kind !== 'ico';
        html += '<div class="result-item">';
        if (isImg) html += '<img class="result-thumb" src="' + URL.createObjectURL(r.blob) + '" alt="' + esc(r.name) + '">';
        else html += '<div class="result-fileicon">' + (r.kind === 'ico' ? 'ICO' : 'FILE') + '</div>';
        html += '<div class="result-info"><strong>' + esc(r.name) + '</strong><div class="small muted">' + bytes(r.blob.size) + (r.note ? '<span> · </span><span class="result-note">' + esc(r.note) + '</span>' : '') + '</div><div class="mt8"><button type="button" class="btn small" data-dl="' + i + '">下载</button></div></div></div>';
      });
      html += '</div>';
      if (results.length > 1) html += '<div class="mt12"><button type="button" class="btn secondary small" id="toolZip">全部打包下载 ZIP（' + results.length + ' 个文件）</button></div>';
      box.innerHTML = html;
      $$('[data-dl]', box).forEach(function (b) { b.addEventListener('click', function () { var r = results[Number(b.getAttribute('data-dl'))]; downloadBlob(r.blob, r.name); }); });
      var zipBtn = $('#toolZip', box);
      if (zipBtn) zipBtn.addEventListener('click', async function () {
        zipBtn.disabled = true;
        try { var zip = await makeZip(results.map(function (r) { return { name: r.name, blob: r.blob }; })); downloadBlob(zip, baseName(st.files[0] ? st.files[0].name : 'chuantu') + '-output.zip'); }
        catch (err) { showMsg('打包失败：' + err.message, 'err'); }
        finally { zipBtn.disabled = false; }
      });
    }
    // 结果预览不自动销毁 URL 直到重新运行/离开
    var prevRender = renderResults;
    renderResults = function (results) { prevRender(results); };
    var runBtn = $('#toolRun', root); runBtn.addEventListener('click', run);
    var resetBtn = $('#toolReset', root);
    if (resetBtn) resetBtn.addEventListener('click', function () {
      st.files.forEach(function (x) { URL.revokeObjectURL(x.url); }); st.files = []; st.wmFile = null; st.results = []; st.showOriginal = false;
      if (st.wmImg && st.wmImg.url) { URL.revokeObjectURL(st.wmImg.url); st.wmImg = null; }
      if (wmInput) wmInput.value = '';
      if (t.id === 'crop') cropState = null;
      if (t.id === 'mosaic') mosaicState = null;
      cropUI = null; liveUI = null; mosaicUI = null; wmUI = null; paletteUI = null;
      var r = $('#toolResult', root); if (r) r.innerHTML = ''; showMsg(''); refreshFiles(); updatePreview();
      // updatePreview 同时会释放上一个结果预览的临时 URL
    });
    // 初始渲染：无文件工具的实时预览立即显示；其他工具显示上传提示
    syncFieldState();
    updatePreview();
  }

  function fieldHtml(f) {
    var attrs = 'id="tf_' + esc(f.name) + '" name="' + esc(f.name) + '"';
    if (f.type === 'checkbox') {
      return '<label class="check-field"><input type="checkbox" ' + attrs + '><span>' + esc(f.label) + '</span></label>' + (f.hint ? '<div class="field-hint">' + esc(f.hint) + '</div>' : '');
    }
    var inner = '';
    var hasRange = f.type === 'number' && f.min != null && f.max != null && (f.max - f.min) > 0 && (f.max - f.min) <= 600;
    if (f.type === 'select') {
      inner = '<select ' + attrs + '>' + (f.options || []).map(function (o) { return '<option value="' + esc(o[0]) + '">' + esc(o[1]) + '</option>'; }).join('') + '</select>';
    } else if (f.type === 'textarea') {
      inner = '<textarea ' + attrs + ' rows="' + (f.rows || 4) + '"' + (f.placeholder ? ' placeholder="' + esc(f.placeholder) + '"' : '') + '>' + esc(f.def || '') + '</textarea>';
    } else if (f.type === 'color') {
      inner = '<input type="color" ' + attrs + '>';
    } else if (f.type === 'file') {
      inner = '<input type="file" ' + attrs + ' accept="' + esc(f.accept || 'image/*') + '">';
    } else if (f.type === 'number') {
      var minA = f.min != null ? ' min="' + f.min + '"' : '', maxA = f.max != null ? ' max="' + f.max + '"' : '', stepA = f.step != null ? ' step="' + f.step + '"' : '';
      var numInput = '<input type="number" ' + attrs + minA + maxA + stepA + ' value="' + esc(f.def != null ? f.def : '') + '">';
      if (hasRange) {
        var rv = f.def != null ? f.def : f.min;
        inner = '<div class="range-row"><input type="range" class="field-range" data-target="tf_' + esc(f.name) + '"' + minA + maxA + stepA + ' value="' + esc(rv) + '" aria-label="' + esc(f.label) + ' 滑块">' + numInput + '</div>';
      } else inner = numInput;
    } else {
      inner = '<input type="text" ' + attrs + ' value="' + esc(f.def != null ? f.def : '') + '">';
    }
    return '<div class="field' + (hasRange ? ' has-range' : '') + '"><label for="tf_' + esc(f.name) + '">' + esc(f.label) + '</label>' + inner + (f.hint ? '<div class="field-hint">' + esc(f.hint) + '</div>' : '') + '</div>';
  }

  function boot() {
    var page = document.body.getAttribute('data-page');
    if (page === 'tools') renderIndex();
    if (page === 'tool') renderTool();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();