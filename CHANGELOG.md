# Changelog

本项目遵循 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

## [2.1.2] - 2026-09-02

### Fixed

- 批量下载遇到 Tampermonkey 扩展名白名单限制时，改由扩展打开下载地址，避免 Edge 将后续文件当作网页弹窗拦截。
- 浏览器接管的下载不再误报为“已完成”，会明确显示为“已交给 Edge 下载”。

## [2.1.1] - 2026-09-02

### Added

- 首个公开版本。
- 读取荔园畅课课程与课件附件。
- 教师允许时优先下载原文件。
- 原文件不可用时退回预览 PDF。
- 单个、全选和选择性批量下载。
- 处理 Tampermonkey 跨域白名单错误，并交由浏览器完成下载。

### Security

- 不保存账号、密码或 Cookie。
- 原文件下载遵循平台返回的 `allow_download` 状态。
