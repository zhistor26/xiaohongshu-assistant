# 薄荷工坊懒猫微服移植说明

## 功能接入

- 第三方 API：支持 OpenAI-compatible Chat Completions 与 Images API。API Key 仅在当前页面内存保存；服务端验证 HTTPS、DNS 地址和每次重定向，默认阻止 SSRF 到本机、内网和保留地址。
- 免密登录：应用入口由懒猫统一认证保护；生产后端只接受带有效 `X-HC-User-ID` 且角色为 `ADMIN` 的请求。
- 小红书登录：镜像内置 `xiaohongshu-cli` 0.6.4。用户从页面主动发起二维码登录，Cookie 保存到 `/lzcapp/var/home`，权限由非 root 运行用户和 `umask 077` 保护。
- 网盘：官方 `lzc-file-chooser-inject.js` 在构建时按固定 SHA-256 下载并打包。项目文件和 PNG 封面均支持从本地或懒猫网盘打开、保存。
- 应用关联：注册 `x-lzc-extension/mintatelier`，网盘通过 `/open?file=%u` 启动应用。

## 许可证状态

上游仓库在移植时没有声明开源许可证。本包使用 `LicenseRef-Proprietary` 并保留上游作者和主页，不擅自重授权。公开分发或提交商店前，打包者必须确认自己是版权持有人，或已经取得版权持有人的明确授权。

官方社区规则允许闭源应用上架；许可证状态不应伪装为开源。`xiaohongshu-cli` 0.6.4 自身声明 Apache-2.0，详见 `THIRD_PARTY_NOTICES.md`。

## 构建与安装

```bash
npm ci
npm test
npm run build
lzc-cli project lint .
lzc-cli project build
lzc-cli lpk info ./cloud.lazycat.app.xiaohongshu-assistant-v1.0.0.lpk
lzc-cli lpk install ./cloud.lazycat.app.xiaohongshu-assistant-v1.0.0.lpk
```

内嵌镜像使用本机 Docker 构建（`images.mint-atelier.builder: local`），构建机需要可用的 Docker Buildx。生成 LPK 不依赖微服在线；只有安装和设备端验收需要 `hclient`/开发者工具连接正常。

`lzc/prepare-content.sh` 会从懒猫官方开发者站下载文件选择器注入脚本，并验证固定 SHA-256；内容发生变化时构建会失败，不会静默打入未知脚本。

## 私有第三方 API

默认只允许公共 HTTPS API。确需访问局域网模型服务时，管理员可以在 manifest 中为服务增加：

```yaml
environment:
  - ALLOWED_PRIVATE_API_HOSTS=ollama.internal
```

仅填写精确主机名，多个主机用英文逗号分隔；不要配置通配符。
