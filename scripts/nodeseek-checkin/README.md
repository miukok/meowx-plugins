# NodeSeek 自动签到

这是一个 MeowX Surge 模块。它匹配 NodeSeek 版面请求、版面响应和一个可修改的 cron 定时任务。签到成功或服务端返回“今天已完成签到”后，会用 `$persistentStore` 记录上海时区日期，同一天不重复签到。成功通知会显示本次获得的鸡腿数量，并在接口返回时显示当前鸡腿总数。

## Cookie 闭环

- 已保存 Cookie 优先用于定时签到。
- 只有服务端明确确认签到成功、今天已经签到，或 NodeSeek 页面响应明确包含登录用户时，才保存 Cookie。
- 明确未登录、Cookie 失效或 HTTP 401 时清除旧 Cookie，并通知重新登录。
- HTTP 403 风控、429、5xx、网络错误和未知响应属于“状态未确定”。已有 Cookie 会保留并等待下一次重试，临时请求 Cookie 不会保存。
- 版面响应捕获只匹配 NodeSeek 首页或版面页，并要求响应正文确认 `__config__.user.member_id`。当前页面使用 `temp-script` Base64 编码时会先解码再校验，不会把访客页或 Cloudflare 页面当成已登录。

## 使用

1. 把 `nodeseek-checkin.js` 放到一个手机能访问的 HTTPS 地址。
2. 把 `.sgmodule` 里的 `script-path` 改成该 JS 的公开 HTTPS 地址。
3. 在 MeowX 的“HTTPS 解密 › 模块”里导入 `.sgmodule` 并安装。
4. 确保 `www.nodeseek.com` 已加入 MITM 主机，打开请求记录与脚本开发模式后访问一次 NodeSeek 版面。

定时任务默认每天北京时间 09:00。修改 `.sgmodule` 中 `cronexp="0 9 * * *"` 的小时和分钟即可，例如 `0 22 * * *` 表示每天 22:00。定时任务要求代理保持连接，手机休眠时会推迟到唤醒后执行。版面请求触发仍作为兜底。
