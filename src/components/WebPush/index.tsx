import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useQuery } from '@tanstack/react-query';
import { useI18n, useTranslation } from '@/lib/i18n';
import { trackGrowth } from '@/lib/growthEvents';
import { detachPush, pushRequest } from '@/lib/pushDevice';
import { capability, currentSubscription, enableDevice, reconcile, type Preferences } from './device';
import styles from './webPush.module.scss';
import DigestOptIn from './DigestOptIn';

export default function WebPushPanel({ hasTeams }: { hasTeams: boolean }) {
  const { t } = useTranslation('common');
  const { locale } = useI18n();
  const account = useSession().data?.user?.id;
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const q = useQuery({
    queryKey: ['push-device', account, locale],
    enabled: !!account && typeof window !== 'undefined',
    queryFn: async () => {
      const support = capability(navigator, window);
      const state = await reconcile(account!, locale);
      return { support, ...state };
    },
    retry: false,
    refetchOnWindowFocus: 'always',
  });
  const { refetch } = q;
  useEffect(() => {
    let disposed = false;
    let permission: PermissionStatus | undefined;
    const refresh = () => void refetch();
    navigator.permissions
      ?.query({ name: 'notifications' })
      .then((result) => {
        if (!disposed) {
          permission = result;
          result.addEventListener('change', refresh);
        }
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      permission?.removeEventListener('change', refresh);
    };
  }, [refetch]);

  async function run(action: () => Promise<void>, message: string) {
    setBusy(true);
    setNotice('');
    try {
      await action();
      setNotice(message);
    } catch {
      setNotice('error');
    } finally {
      await refetch();
      setBusy(false);
    }
  }

  async function enable() {
    const result = await Notification.requestPermission();
    trackGrowth('push_permission', { result });
    if (result !== 'granted') throw new Error('permission');
    await enableDevice(account!);
    const confirmed = await reconcile(account!, locale);
    if (!confirmed.enabled || !confirmed.active) throw new Error('device not linked');
    trackGrowth('push_enable', {});
  }
  const state = q.data;
  const hint =
    state?.support !== 'supported' ? state?.support : !state.enabled ? 'unavailable' : state.active ? 'on' : 'off';
  const keys: (keyof Preferences)[] = ['pushStart', 'pushGoal', 'pushFinal'];
  return (
    <section className={styles.panel} aria-labelledby="bildirimler" aria-busy={busy}>
      <h2 id="bildirimler" className={styles.title}>
        {t('push.title')}
      </h2>
      <p className={styles.note}>{t(hasTeams ? 'push.teams' : 'push.empty')}</p>
      {q.isError ? (
        <button type="button" className={styles.ghost} onClick={() => void refetch()}>
          {t('retry')}
        </button>
      ) : !state ? (
        <span role="status">{t('loading')}</span>
      ) : (
        <>
          <div className={styles.row}>
            <p className={styles.text}>{t(hint === 'ios' ? 'pwa.ios' : 'push.' + hint)}</p>
            {state.active ? (
              <button
                type="button"
                className={styles.ghost}
                disabled={busy}
                onClick={() => void run(detachPush, 'disabled')}
              >
                {t('push.disable')}
              </button>
            ) : (
              state.enabled &&
              state.support === 'supported' && (
                <button
                  type="button"
                  className={styles.btn}
                  disabled={busy}
                  onClick={() => void run(enable, 'enabled')}
                >
                  {t('push.enable')}
                </button>
              )
            )}
          </div>
          <fieldset className={styles.options} disabled={busy}>
            <legend>{t('push.account')}</legend>
            {keys.map((key) => (
              <label className={styles.check} key={key}>
                <input
                  type="checkbox"
                  checked={state.preferences[key]}
                  onChange={(e) => {
                    const value = e.target.checked;
                    void run(async () => {
                      await pushRequest('preferences', { key, value, account });
                    }, 'saved');
                  }}
                />
                {t('push.' + key)}
              </label>
            ))}
          </fieldset>
          {state.active && state.enabled && (
            <button
              type="button"
              disabled={busy}
              className={styles.ghost}
              onClick={() =>
                void run(async () => {
                  await pushRequest('test', { account, token: JSON.stringify(await currentSubscription()) });
                }, 'accepted')
              }
            >
              {t('push.test')}
            </button>
          )}
        </>
      )}
      <span role="status" aria-live="polite" className={styles.note}>
        {q.isError ? t('push.error') : notice && t('push.' + notice)}
      </span>
      <DigestOptIn />
    </section>
  );
}
