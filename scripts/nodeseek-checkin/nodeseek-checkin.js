/// <reference types="@meowx/script-dev/script" />

// NodeSeek 每日自动签到
// Cookie 闭环：只有服务端确认登录后才保存 Cookie。明确未登录会清除旧 Cookie，
// 网络、风控和服务器错误会保留已验证 Cookie，等待下一次重试。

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

function parseJSON(body) {
  try { return JSON.parse(body || '{}'); } catch (_) { return {}; }
}

function responseMessage(result) {
  return String(result?.message || '');
}

function extractReward(result) {
  const gain = result?.gain ?? result?.reward ?? result?.data?.gain ?? result?.data?.reward ?? result?.data?.chickenLegs;
  const current = result?.current ?? result?.data?.current;
  return {
    gainText: gain == null || gain === '' ? '' : `，获得 ${gain} 个鸡腿`,
    currentText: current == null || current === '' ? '' : `，当前共有 ${current} 个鸡腿`,
  };
}

function isAuthFailure(status, message) {
  return status === 401 || /USER NOT FOUND|未登录|请先登录|登录失效|unauthorized/i.test(message);
}

function clearSavedCookie() {
  if (savedCookie) $persistentStore.write('', COOKIE_KEY);
}

function persistVerifiedCookie(cookie) {
  if (!cookie || cookie === savedCookie) return false;
  $persistentStore.write(cookie, COOKIE_KEY);
  notify('NodeSeek Cookie 已保存', '', '已确认登录状态并保存 Cookie，定时签到可以直接使用');
  return true;
}

function notifySignResult(status, result) {
  const message = responseMessage(result);
  const reward = extractReward(result);
  if (result?.success === true) {
    const text = `签到成功${reward.gainText}${reward.currentText}${message ? `：${message}` : ''}`;
    console.log(`[NodeSeek] ✅ ${text}`);
    notify('NodeSeek 签到成功', '', text);
    return 'signed';
  }
  if (message.includes('已完成签到')) {
    const text = `今天已经签到${reward.gainText}${reward.currentText}`;
    console.log(`[NodeSeek] ✅ ${text}`);
    notify('NodeSeek 签到成功', '', text);
    return 'signed';
  }
  if (isAuthFailure(status, message)) {
    console.log('[NodeSeek] ⚠️ Cookie 已失效或未登录');
    return 'auth';
  }
  const text = `签到失败${message ? `：${message}` : `（HTTP ${status}）`}`;
  console.log(`[NodeSeek] ❌ ${text}`);
  notify('NodeSeek 签到失败', '', text);
  return 'transient';
}

function decodeBase64UTF8(value) {
  try {
    const binary = atob(String(value || '').replace(/\s+/g, ''));
    let encoded = '';
    for (let i = 0; i < binary.length; i += 1) {
      encoded += `%${binary.charCodeAt(i).toString(16).padStart(2, '0')}`;
    }
    return decodeURIComponent(encoded);
  } catch (_) {
    return '';
  }
}

function pageConfig(body) {
  // NodeSeek 当前页面把 JSON 放在 <script id="temp-script"> 的 Base64 中，
  // 再由页面脚本赋给 window.__config__。保留明文 JSON 兼容旧版页面。
  const encoded = body.match(/<script[^>]*\bid=["']temp-script["'][^>]*>([\s\S]*?)<\/script>/i)?.[1];
  if (encoded) {
    try { return JSON.parse(decodeBase64UTF8(encoded.trim())); } catch (_) {}
  }
  const plain = body.match(/__config__\s*=\s*(\{[\s\S]{0,12000}\})/i)?.[1];
  if (plain) {
    try { return JSON.parse(plain); } catch (_) {}
  }
  return null;
}

function captureLoggedInPage() {
  const status = Number($response.status || $response.statusCode || 0);
  const body = String($response.body || '');
  if (status < 200 || status >= 300 || !requestCookie) return;

  // 只接受带 member_id 的用户对象，不把访客页的 user:null 或 Cloudflare 页面误认为登录成功。
  const user = pageConfig(body)?.user;
  if (user && user.member_id != null && user.member_id !== '') persistVerifiedCookie(requestCookie);
}

const isResponsePhase = typeof $response !== 'undefined' && $response;
const isScheduled = !isResponsePhase && (typeof $request === 'undefined' || !$request);
const requestHeaders = (typeof $request !== 'undefined' && $request) ? ($request.headers || {}) : {};
const requestCookie = requestHeaders.Cookie || requestHeaders.cookie;
const savedCookie = $persistentStore.read(COOKIE_KEY) || '';

if (isResponsePhase) {
  captureLoggedInPage();
  finish();
} else {
  const day = shanghaiDay();
  const isBoardRequest = isScheduled || /^https:\/\/www\.nodeseek\.com\/(?:|board(?:\/.*)?|api\/attendance\/board(?:\?.*)?)$/i.test($request.url);

  if (!isScheduled && !isBoardRequest) {
    finish();
  } else if ($persistentStore.read(STORE_KEY) === day) {
    // 当天已完成签到，不重复请求。响应阶段仍会负责捕获首次登录 Cookie。
    finish();
  } else {
    const candidates = [];
    if (savedCookie) candidates.push({ value: savedCookie, source: 'saved' });
    if (requestCookie && requestCookie !== savedCookie) candidates.push({ value: requestCookie, source: 'request' });

    if (candidates.length === 0) {
      console.log('[NodeSeek] 需要获取 Cookie');
      notify('NodeSeek 需要获取 Cookie', '', '没有已验证的 Cookie，请先打开 NodeSeek 并保持登录');
      finish();
    } else {
      const previousLock = Number($persistentStore.read(LOCK_KEY) || 0);
      if (previousLock && Date.now() - previousLock < 30_000) {
        finish();
      } else {
        $persistentStore.write(String(Date.now()), LOCK_KEY);

        function runAttempt(index) {
          const candidate = candidates[index];
          $httpClient.post({
            url: 'https://www.nodeseek.com/api/attendance?random=false',
            headers: {
              Cookie: candidate.value,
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

            const status = response.status || response.statusCode;
            const body = data || response.body || '';
            const result = parseJSON(body);
            const kind = notifySignResult(status, result);

            if (kind === 'signed') {
              $persistentStore.write(day, STORE_KEY);
              if (candidate.source === 'request') persistVerifiedCookie(candidate.value);
              finish();
              return;
            }

            if (kind === 'auth') {
              // 已保存 Cookie 失效时，若本次页面带来了另一份 Cookie，立即只重试一次。
              if (candidate.source === 'saved' && index + 1 < candidates.length) {
                clearSavedCookie();
                console.log('[NodeSeek] 旧 Cookie 失效，改用当前请求 Cookie 重试');
                runAttempt(index + 1);
                return;
              }
              clearSavedCookie();
              notify('NodeSeek 签到失败', '需要重新获取 Cookie', '服务端确认当前 Cookie 无效，请重新登录 NodeSeek');
              finish();
              return;
            }

            // transient：HTTP 5xx、429、403 风控、网络错误或未知响应。
            // 已验证的 Cookie 保留，未验证的请求 Cookie 不保存，下一次再验证。
            if (candidate.source === 'saved') {
              console.log('[NodeSeek] 保留已验证 Cookie，等待下一次签到重试');
            } else {
              console.log('[NodeSeek] 本次 Cookie 未获服务端确认，暂不保存');
            }
            finish();
          });
        }

        runAttempt(0);
      }
    }
  }
}
