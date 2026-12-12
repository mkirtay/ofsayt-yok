type InstallEvent = Event & {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

export type Offer = { install?: () => Promise<void>; dismiss: () => void };
const KEY = 'scor3.install.dismissedUntil';

export function listenForInstall(win: Window, show: (offer: Offer | null) => void) {
  const nav = win.navigator as Navigator & { standalone?: boolean };
  const mode = win.matchMedia('(display-mode: standalone)');
  const ios = /iPhone|iPad|iPod/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  let hidden = false;
  try {
    hidden = Number(win.localStorage.getItem(KEY)) > Date.now();
  } catch { /* Depolama kapalıysa yalnız bu oturumda gizle. */ }

  const eligible = () => !hidden && !mode.matches && !nav.standalone;
  const hide = () => {
    hidden = true;
    show(null);
  };
  const dismiss = () => {
    hide();
    try {
      win.localStorage.setItem(KEY, String(Date.now() + 30 * 86400000));
    } catch { /* Oturum içi tercih korunur. */ }
  };
  const onPrompt = (event: Event) => {
    if (!eligible()) return;
    event.preventDefault();
    const prompt = event as InstallEvent;
    show({
      dismiss,
      async install() {
        if (!eligible()) return;
        hide();
        try {
          await prompt.prompt();
          if ((await prompt.userChoice).outcome === 'dismissed') dismiss();
        } catch { /* Tarayıcı artık yüklemeye izin vermiyor. */ }
      },
    });
  };

  const early = win as Window & { scor3Capture?: EventListener; scor3Install?: Event };
  if (early.scor3Capture) win.removeEventListener('beforeinstallprompt', early.scor3Capture);
  if (early.scor3Install) onPrompt(early.scor3Install);
  delete early.scor3Capture;
  delete early.scor3Install;
  if (ios && eligible()) show({ dismiss });
  win.addEventListener('beforeinstallprompt', onPrompt);
  win.addEventListener('appinstalled', hide);
  mode.addEventListener?.('change', hide);
  return () => {
    win.removeEventListener('beforeinstallprompt', onPrompt);
    win.removeEventListener('appinstalled', hide);
    mode.removeEventListener?.('change', hide);
  };
}
