# NodeSeek 自动签到

这是一个 MeowX Surge 模块。它只匹配 NodeSeek 版面请求，并提供一个可修改的 cron 定时任务。签到时优先使用已保存 Cookie。只有服务端明确确认签到成功或今天已经签到时，才会保存当前请求里的 Cookie。未登录或 Cookie 失效时不会保存，并会清除旧 Cookie，保证定时任务不会反复使用无效凭据。签到成功或服务端返回“今天已完成签到”后，会用 `$persistentStore` 记录上海时区日期，同一天不再重复请求。成功通知会显示本次获得的鸡腿数量，并在接口返回时显示当前鸡腿总数。

## 使用

1. 把 `nodeseek-checkin.js` 放到一个手机能访问的 HTTPS 地址。
2. 把 `.sgmodule` 里的 `script-path` 改成该 JS 的公开 HTTPS 地址。
3. 在 MeowX 的“HTTPS 解密 › 模块”里导入 `.sgmodule` 并安装。
4. 确保 `www.nodeseek.com` 已加入 MITM 主机，打开请求记录与脚本开发模式后访问一次 NodeSeek 版面。

Cookie 只会在签到失败后保存在 MeowX 的 `$persistentStore` 中，脚本不会打印 Cookie。定时任务默认每天北京时间 09:00，修改 `.sgmodule` 中 `cronexp="0 9 * * *"` 的小时和分钟即可，例如 `0 22 * * *` 表示每天 22:00。定时任务要求代理保持连接，手机休眠时会推迟到唤醒后执行。版面请求触发仍作为兜底。
