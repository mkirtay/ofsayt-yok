import { useRef } from 'react';
import { useMotionPause } from '@/hooks/useMotionPause';
import turf from './turf.module.scss';
import styles from './firstMeetingScene.module.scss';

/**
 * İlk karşılaşma: iki takımın karşılaşma geçmişi yokken H2H kutusunun boş durumu. Kutu genişliğinde 96 px saha; iki
 * oyuncu kenarlardan orta yuvarlağa gelir, top başlama noktasında belirir, yuvarlak bir kez nabız atar. Döngü 5 sn;
 * ekran dışı/arka planda durur, Hareketi azalt'ta buluşma karesi (oyuncular yuvarlakta, top ortada) görünür.
 */
export default function FirstMeetingScene() {
  const ref = useRef<HTMLDivElement>(null);
  useMotionPause(ref);
  return (
    <div ref={ref} className={`${turf.turf} ${styles.root}`} aria-hidden="true" data-testid="first-meeting-scene">
      <span className={turf.stripes} />
      <span className={turf.centerLine} />
      <span className={`${turf.centerCircle} ${styles.circle}`} />
      <span className={`${styles.player} ${styles.playerHome} ${turf.home}`} />
      <span className={`${styles.player} ${styles.playerAway} ${turf.away}`} />
      <span className={`${turf.ball} ${styles.ball}`} />
    </div>
  );
}
