# Chuantu Image Toolbox

传图图片工具箱（[tools.chuantu.de](https://tools.chuantu.de/)）的公开源码仓库。

27 个图片工具全部在浏览器里用 Canvas / WebGL 本地处理：**图片不上传服务器、不经过 GitHub、不需要后端接口或数据库**。

[![CI](https://github.com/luwei571/chuantu-toolbox/actions/workflows/ci.yml/badge.svg)](https://github.com/luwei571/chuantu-toolbox/actions/workflows/ci.yml)
[![CodeQL](https://github.com/luwei571/chuantu-toolbox/actions/workflows/codeql.yml/badge.svg)](https://github.com/luwei571/chuantu-toolbox/actions/workflows/codeql.yml)
[![OpenSSF Scorecard](https://github.com/luwei571/chuantu-toolbox/actions/workflows/scorecard.yml/badge.svg)](https://github.com/luwei571/chuantu-toolbox/actions/workflows/scorecard.yml)
[![Deploy GitHub Pages](https://github.com/luwei571/chuantu-toolbox/actions/workflows/pages.yml/badge.svg)](https://github.com/luwei571/chuantu-toolbox/actions/workflows/pages.yml)

## 在线地址

- 工具箱目录：<https://tools.chuantu.de/tools/>
- 单个工具：`https://tools.chuantu.de/tool/?t=<id>`，例如 <https://tools.chuantu.de/tool/?t=crop>
- 主站入口：<https://chuantu.de/tools>

## 27 个工具

- **基础处理（8）**：`compress` 压缩图片、`resize` 调整尺寸、`crop` 裁剪、`rotate` 旋转与翻转、`convert` 格式转换、`exif` 去除照片隐私、`palette` 吸管取色、`targetsize` 压缩到指定大小
- **美化编辑（6）**：`watermark` 加水印、`round` 圆角/圆形、`adjust` 调色与滤镜、`border` 边框/留白、`bgfill` PNG 加背景色、`mosaic` 局部打码
- **组合工具（2）**：`merge` 拼长图、`split` 切图/九宫格
- **滤镜特效（8）**：`emboss` 浮雕画、`edge` 边缘检测、`sketch` 铅笔素描、`duotone` 双色调、`woodcut` 版画效果、`aged` 老化/绿化、`dither` 抖动/网格化、`noise` 加噪点
- **生成素材（3）**：`solidbg` 纯色/渐变背景图、`iconpack` 多尺寸图标、`barcode` 条码批量生成

### 已知边界

- 输出格式支持 JPG / PNG / WebP；GIF、BMP 可以作为输入读取，但浏览器端无法重新编码为这两种格式（旧服务端版曾支持输出 GIF/BMP）。
- 压缩工具的 PNG 压缩级别（6/9）由构建时打包进站点的本地 fflate（MIT）编码器按真实 zlib 级别执行，不请求外部 CDN；透明通道和无损像素保持不变。
- 调整尺寸工具的右侧实时预览带拖拽框，鼠标或触屏拖动边框/四角即可等比调整输出尺寸。
- 受浏览器内存限制，建议单张不超过 20 MB、4000 万像素；打包/拼接总像素超过 4000 万时会给出错误提示。
- 所有处理结果只通过浏览器下载，服务器和 CI 不保存、不接触任何用户图片。

## 目录结构

```text
src/
  assets/
    tool.js            # 27 个工具定义、处理算法和拖拽/实时预览 UI
    i18n.js            # 多语言运行时（12 种语言，按需加载语言包）
    i18n/*.json        # 裁剪到工具箱文案的多语言词典
    *.css               # 页面样式
  pages/
    index.html         # 跳转到 /tools/
    tools/index.html   # 工具箱首页
    tool/index.html    # 单个工具工作台（?t=<id>）
    ......
scripts/
  build.mjs            # 生成 dist/（CNAME、sitemap、robots、manifest、资源版本号）
  serve.mjs            # 本地静态预览服务器
  check-public-safety.mjs  # 公开仓库敏感信息门禁
tests/
  unit/                # 构建完整性与公开库安全检查
  e2e/                 # Playwright：27 个工具全量处理、拖拽、移动端、多语言、跨浏览器
```

## 本地开发

```bash
npm ci
npm run build
npm run serve       # 按终端提示打开本地 /tools/ 预览地址
npm test            # 构建 + 单元测试 + 公开库安全检查
npx playwright install chromium
npm run test:e2e:chromium
npm run test:e2e   # 需要已安装 firefox / webkit 浏览器
```

## CI / CD 与 GitHub 能力

- **CI**（`ci.yml`）：每次 push / PR 运行构建、单测、公开库安全检查、gitleaks 全历史扫描和 Playwright 端到端测试（Chromium 全量 27 工具、移动视口、Firefox/WebKit 冒烟）。
- **Deploy GitHub Pages**（`pages.yml`）：主分支通过验证后自动构建并部署到 GitHub Pages，自定义域名为 `tools.chuantu.de`，无需任何密钥。
- **Release**（`release.yml`）：推送 `v*.*.*` 标签后重新测试、构建 `chuantu-toolbox-dist.zip`、生成 SHA-256、构建来源证明（artifact attestation）并创建 GitHub Release。
- **CodeQL**（`codeql.yml`）：JavaScript 代码扫描，push / PR / 每周定时。
- **Dependency Review**（`dependency-review.yml`）：在 PR 中拦截高危依赖变更。
- **OpenSSF Scorecard**（`scorecard.yml`）：供应链安全评分并上传 SARIF 到 Code Scanning。
- **Dependabot**（`dependabot.yml`）：每周检查 npm 依赖和 GitHub Actions SHA 更新。
- 仓库启用 Secret scanning + Push protection、Dependabot alerts、分支保护（主分支必须通过 CI、禁止强推/删除、需通过 PR）。

## 公开仓库安全约束

本仓库完全公开，**禁止提交**任何密钥、Token、Cloudflare 配置、数据库导出、管理员路径、内网 IP、本机绝对路径或用户数据。提交前请先运行：

```bash
npm run check:safety
```

CI 还会用 gitleaks 扫描完整 git 历史，GitHub 侧启用 Secret scanning push protection 阻止凭据被推送。详见 [SECURITY.md](SECURITY.md)。