import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { useTranslation } from '@/lib/i18n';
import Container from '../Container';
import styles from '../WebPush/webPush.module.scss';
import { listenForInstall, type Offer } from './install';

export default function Pwa() {
  const { t } = useTranslation('common');
  const { pathname } = useRouter();
  const [offer, setOffer] = useState<Offer | null>(null);
  const [connection, setConnection] = useState<'online' | 'offline' | 'reconnect'>('online');

  useEffect(() => {
    if (window.top !== window.self) return;
    const offline = () => setConnection('offline');
    // Ağın geri gelmesi, ekrandaki verinin yenilendiği anlamına gelmez.
    const online = () => setConnection(prev => prev === 'offline' ? 'reconnect' : prev);
    const sync = () => navigator.onLine ? online() : offline();
    sync();
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    window.addEventListener('pageshow', sync);
    const clicked = (event: MessageEvent) => {
      if (event.source === navigator.serviceWorker.controller && event.data?.type === 'scor3-push-click') {
        void import('@/lib/growthEvents').then(({ trackGrowth }) => trackGrowth('push_click', {}));
      }
    };
    navigator.serviceWorker?.addEventListener('message', clicked);
    const unsubscribe = listenForInstall(window, setOffer);
    if (process.env.NODE_ENV === 'production' && window.isSecureContext && 'serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {
        // Site, service worker erişimi engellendiğinde de çalışır.
      });
    }
    return () => {
      navigator.serviceWorker?.removeEventListener('message', clicked);
      unsubscribe();
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
      window.removeEventListener('pageshow', sync);
    };
  }, []);

  if (/^\/(auth|odeme|admin|embed)(\/|$)/.test(pathname)) return null;
  if (connection !== 'online') {
    return (
      <div role="alert" className={styles.connection}>
        {t(`pwa.${connection}`)}
        {connection === 'reconnect' && (
          <button type="button" className={styles.ghost} onClick={() => window.location.reload()}>{t('refreshPage')}</button>
        )}
      </div>
    );
  }
  if (!offer || !['/', '/profile', '/bugun', '/matches/[slug]'].includes(pathname)) return null;
  return (
    <Container>
      <aside className={styles.panel}>
        <div className={styles.row}>
          <p className={styles.text}>{t(offer.install ? 'pwa.intro' : 'pwa.ios')}</p>
          {offer.install && <button type="button" className={styles.btn} onClick={offer.install}>{t('pwa.install')}</button>}
          <button type="button" className={styles.ghost} onClick={offer.dismiss}>{t('close')}</button>
        </div>
      </aside>
    </Container>
  );
}
