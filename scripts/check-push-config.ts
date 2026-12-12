// Isolated CLI probe. No subscriptions, network calls, secret output or persistent flag changes.
import { webPushEnabled } from '../src/lib/webPush';

process.env.WEB_PUSH_MODE = 'live';
process.env.WEB_PUSH_KILL_SWITCH = '0';
if (webPushEnabled()) {
  console.log('VAPID OK');
} else {
  console.error('VAPID configuration invalid or missing');
  process.exitCode = 1;
}
