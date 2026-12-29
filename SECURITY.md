# Security Policy

## 公开仓库原则

`chuantu-toolbox` 是公开仓库，只包含浏览器端静态前端代码、测试和公开文档。

- 不存放任何密钥、API Token、账号密码、Cloudflare 配置、数据库文件或导出数据、内网地址、本机绝对路径和用户数据。
- 所有图片处理都在访问者浏览器本地完成，用户图片不会上传到本仓库或任何服务器。
- CI 不使用任何自定义 Secrets；来自 Fork 的 PR 使用 `pull_request` 事件且不会获得仓库密钥。

## 报告安全问题

请通过 GitHub 仓库的 **Security → Advisories → Report a vulnerability** 私下提交安全报告，不要在公开 Issue 中披露敏感细节。

## 自动化安全措施

- GitHub Secret scanning 与 Push protection
- GitHub Dependabot alerts、安全更新和版本更新 PR
- CodeQL 代码扫描
- Dependency Review 拦截高危依赖变更
- gitleaks 全历史扫描
- 公开库安全门禁脚本 `scripts/check-public-safety.mjs`
- 主分支保护要求 CI 通过后方可合并