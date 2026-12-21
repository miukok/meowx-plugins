/// <reference types="@meowx/script-dev/script" />

// NodeSeek 每日自动签到
// 触发条件：NodeSeek 版面页或签到状态接口。优先使用已保存 Cookie，
// 本地没有 Cookie 或请求 Cookie 发生变化时会保存当前请求里的 Cookie。

const STORE_KEY = 'nodeseek.checkin.day';
const LOCK_KEY = 'nodeseek.checkin.lock';
const COOKIE_KEY = 'nodeseek.cookie';

function shanghaiDay() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function finish() {
  $done({});
}

function notify(title, subtitle, body) {
  try { $notification.post(title, subtitle || '', body || ''); } catch (_) {}
}

function clearSavedCookie() {
  if (savedCookie) $persistentStore.write('', COOKIE_KEY);
}

function saveRequestCookieIfNeeded() {
  if (!requestCookie || requestCookie === savedCookie) return false;
  $persistentStore.write(requestCookie, COOKIE_KEY);
  notify('NodeSeek Cookie 已保存', '', '已保存当前登录 Cookie，定时签到可以直接使用');
  return true;
}

function logResult(response) {
  let result;
  try {
    result = JSON.parse(response.body || '{}');
  } catch (_) {
    const text = `HTTP ${response.status}`;
    console.log(`[NodeSeek] 签到响应无法解析，${text}`);
    notify('NodeSeek 签到失败', '', text);
    return;
  }

  const message = String(result.message || '');
  const rawGain = result.gain ?? result.reward ?? result.data?.gain ?? result.data?.reward ?? result.data?.chickenLegs;
  const rawCurrent = result.current ?? result.data?.current;
  const gainText = rawGain == null || rawGain === '' ? '' : `，获得 ${rawGain} 个鸡腿`;
  const currentText = rawCurrent == null || rawCurrent === '' ? '' : `，当前共有 ${rawCurrent} 个鸡腿`; 
  if (result.success === true) {
    const gain = gainText;
    const text = `签到成功${gain}${currentText}${message ? `：${message}` : ''}`;
    console.log(`[NodeSeek] ✅ ${text}`);
    notify('NodeSeek 签到成功', '', text);
    return;
  }
  if (message.includes('已完成签到')) {
    const alreadyText = `今天已经签到${gainText}${currentText}`;
    console.log(`[NodeSeek] ✅ ${alreadyText}`);
    notify('NodeSeek 签到成功', '', alreadyText);
    return;
  }
  if (response.status === 401 || /USER NOT FOUND|未登录|请先登录|登录失效|unauthorized/i.test(message)) {
    clearSavedCookie();
    console.log('[NodeSeek] ⚠️ Cookie 已失效或未登录');
    notify('NodeSeek 签到失败', '需要重新获取 Cookie', '当前 Cookie 已失效或未登录');
    return;
  }
  const text = `签到失败${message ? `：${message}` : `（HTTP ${response.status}）`}`;
  console.log(`[NodeSeek] ❌ ${text}`);
  notify('NodeSeek 签到失败', '', text);
}

const day = shanghaiDay();
const isScheduled = typeof $request === 'undefined' || !$request;
const requestHeaders = isScheduled ? {} : ($request.headers || {});
const requestCookie = requestHeaders.Cookie || requestHeaders.cookie;
const savedCookie = $persistentStore.read(COOKIE_KEY) || '';

const isBoardRequest = isScheduled || /^https:\/\/www\.nodeseek\.com\/(?:|board(?:\/.*)?|api\/attendance\/board(?:\?.*)?)$/i.test($request.url);
const cookie = savedCookie || requestCookie;

if (!isScheduled && !isBoardRequest) {
  finish();
} else if (!cookie) {
  console.log('[NodeSeek] 需要获取 Cookie');
  notify('NodeSeek 需要获取 Cookie', '', '签到请求没有可用 Cookie，请先打开 NodeSeek 并保持登录');
  finish();
} else if ($persistentStore.read(STORE_KEY) === day) {
  finish();
} else {
  const previousLock = Number($persistentStore.read(LOCK_KEY) || 0);
  if (previousLock && Date.now() - previousLock < 30_000) {
    finish();
  } else {
    $persistentStore.write(String(Date.now()), LOCK_KEY);
    $httpClient.post({
        url: `https://www.nodeseek.com/api/attendance?random=false`,
        headers: {
          Cookie: cookie,
          'User-Agent': requestHeaders['User-Agent'] || requestHeaders['user-agent'] || 'MeowX',
          Origin: 'https://www.nodeseek.com',
          Referer: 'https://www.nodeseek.com/board',
          'Content-Type': 'application/json',
          'Content-Length': '0',
          Accept: 'application/json, text/plain, */*',
        },
        body: '',
      }, (error, response, data) => {
        if (error || !response) {
          const text = `请求失败：${error || '没有响应'}`;
          console.log(`[NodeSeek] ❌ ${text}`);
          notify('NodeSeek 签到失败', '', text);
          finish();
          return;
        }

        logResult({ status: response.status || response.statusCode, body: data || response.body || '' });
        // 成功或服务端明确表示今天已签到后才记日期，失败时下次访问仍会重试。
        let result;
        try { result = JSON.parse(data || response.body || '{}'); } catch (_) { result = {}; }
        const message = String(result.message || '');
        const signed = result.success === true || message.includes('已完成签到');
        if (signed) {
          $persistentStore.write(day, STORE_KEY);
          // 成功签到也保存 Cookie，避免第二天定时任务没有凭据。
          saveRequestCookieIfNeeded();
        }
        finish();
    });
  }
}
