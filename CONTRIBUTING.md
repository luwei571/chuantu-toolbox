# Contributing

欢迎提交 Issue 和 Pull Request。

1. Fork 本仓库并从 `main` 创建分支。
2. 修改后至少运行：

   ```bash
   npm ci
   npm test
   npx playwright install chromium
   npm run test:e2e:chromium
   npm run check:safety
   ```

3. 确保不引入任何敏感信息（密钥、内网地址、本机路径、数据库导出等）。
4. 所有第三方 GitHub Actions 必须固定到完整 commit SHA，并保留版本注释。
5. PR 需要让 CI 全部通过后由维护者合并；来自 Fork 的 PR 不要依赖仓库 Secrets。

新增工具时请同步更新 `tool.js` 中的工具定义、测试和 README 的 27 工具清单。