// 홈 화면 추가(PWA) 안내(8장 저장소 축출 대응: 홈 화면에 추가된 사이트는 축출 규칙이 완화된다).
// 강요하지 않고 안내만 한다. 이미 설치해서 열었거나 사용자가 닫았으면 보이지 않는다.

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: BeforeInstallPromptEvent | null = null;

/** 앱 시작 때 한 번: 브라우저의 설치 제안을 잡아 둔다(Chrome·Edge·Android) */
export function captureInstallPrompt(win: Window = window): void {
  win.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
  });
  win.addEventListener('appinstalled', () => (deferred = null));
}

export function isStandalone(win: Window = window): boolean {
  return win.matchMedia?.('(display-mode: standalone)').matches || (win.navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function isIos(ua: string = navigator.userAgent, touch = navigator.maxTouchPoints): boolean {
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch > 1);
}

/** 안내 문구(HTML). 보일 필요가 없으면 빈 문자열 */
export function installHint(dismissed: boolean, win: Window = window): string {
  if (dismissed || isStandalone(win)) return '';
  const how = deferred
    ? '<button type="button" id="install">홈 화면에 설치</button>'
    : isIos()
      ? '<span>Safari의 공유 버튼 → "홈 화면에 추가"를 누르세요.</span>'
      : '<span>브라우저 메뉴의 "홈 화면에 추가" 또는 "앱 설치"를 쓰세요.</span>';
  return `<div class="install-hint note"><span>홈 화면에 추가하면 앱처럼 열리고, 브라우저가 기록을 지우는 일이 줄어요.</span> ${how} <button type="button" class="quiet" id="install-close">닫기</button></div>`;
}

export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false;
  await deferred.prompt();
  const { outcome } = await deferred.userChoice;
  deferred = null;
  return outcome === 'accepted';
}
