import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useI18n, useTranslation } from '@/lib/i18n';
import TeamLogo from '@/components/TeamLogo';
import { buildMatchHref } from '@/utils/matchUrl';
import { leagueNameById } from '@/utils/leagueName';
import { formPillOpponent, type FormPillMatch, type FormPillWithMatch } from '@/utils/matchForm';
import styles from './formPills.module.scss';

/** Kart genişliği (px) ve ekran kenarından en az boşluk — kenardaki kutularda kart ekran dışına taşmasın. */
export const FORM_CARD_WIDTH = 232;
const EDGE_GAP = 8;
const CLOSE_DELAY_MS = 120;

/** Kartın sol kenarı: kutunun ortasına hizalı, görünür alana sıkıştırılmış. */
export function formCardLeft(pillCenterX: number, viewportWidth: number, width = FORM_CARD_WIDTH): number {
  const w = Math.min(width, viewportWidth - EDGE_GAP * 2);
  const left = pillCenterX - w / 2;
  return Math.max(EDGE_GAP, Math.min(left, viewportWidth - w - EDGE_GAP));
}

/** "29 Kas" / "29 Nov" — ISO gün (YYYY-MM-DD) UTC olarak okunur (saat dilimi günü kaydırmasın). */
export function formShortDate(iso: string | undefined, locale: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '';
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'tr-TR', { day: 'numeric', month: 'short', timeZone: 'UTC' })
    .format(d)
    .replace('.', '');
}

type Pos = { left: number; top: number; above: boolean };

type Props = {
  pills: FormPillWithMatch[];
  /** Kutuların ait olduğu takım (rakip ve E/D bunun açısından). */
  teamId: string | number;
};

/**
 * "Son 5 Maç" kutuları. Maçı bilinen kutu ilgili maç sayfasına bağlantıdır; üzerine gelince / odaklanınca /
 * dokununca küçük kart (rakip, E/D, skor, tarih, turnuva) açılır. Kart portal + `position: fixed` (maç kartı
 * `overflow: hidden` ve ayrılmış H2H kutusu kırpmasın); yerleşimi etkilemez (CLS yok). Dokunmatikte ilk dokunuş kartı
 * açar, ikinci dokunuş maça gider; dışarı dokunmak / Esc / kaydırma kapatır.
 */
export default function FormPills({ pills, teamId }: Props) {
  const { t } = useTranslation('match');
  const { t: tl } = useTranslation('leagues');
  const { locale } = useI18n();
  const [open, setOpen] = useState<{ index: number; pos: Pos } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const pointerType = useRef<string>('mouse');
  // Dokunuş başladığında bu kutunun kartı zaten açık mıydı? (Dokunuş önce odak verir → odak kartı açar; tıklamada
  // "açık" görünür. Karar dokunuşun BAŞINDAKİ duruma göre: kapalıysa yalnız aç, açıksa maça git.)
  const openAtDown = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const baseId = useId();

  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };
  const close = useCallback(() => {
    cancelClose();
    setOpen(null);
  }, []);
  const scheduleClose = () => {
    cancelClose();
    closeTimer.current = setTimeout(() => setOpen(null), CLOSE_DELAY_MS);
  };

  const openAt = (index: number, el: HTMLElement) => {
    cancelClose();
    const r = el.getBoundingClientRect();
    const vw = document.documentElement.clientWidth || window.innerWidth;
    // Altta yer yoksa (≈ 110 px kart) üstte aç.
    const above = window.innerHeight - r.bottom < 130 && r.top > 130;
    setOpen({ index, pos: { left: formCardLeft(r.left + r.width / 2, vw), top: above ? r.top - 6 : r.bottom + 6, above } });
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (rootRef.current?.contains(target) || cardRef.current?.contains(target)) return;
      close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', close, { passive: true, capture: true });
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close, { capture: true });
      window.removeEventListener('resize', close);
    };
  }, [open, close]);

  useEffect(() => () => cancelClose(), []);

  const resultLabel = (v: FormPillWithMatch['variant']) => (v === 'win' ? t('formWin') : v === 'loss' ? t('formLoss') : t('formDraw'));
  const variantClass = (v: FormPillWithMatch['variant']) =>
    v === 'win' ? styles.formPillWin : v === 'loss' ? styles.formPillLoss : styles.formPillDraw;

  const describe = (m: FormPillMatch, variant: FormPillWithMatch['variant']) => {
    const opp = formPillOpponent(m, teamId);
    const date = formShortDate(m.date, locale);
    return `${resultLabel(variant)}: ${opp.name} ${opp.score}${date ? `, ${date}` : ''}`;
  };

  const openPill = open ? pills[open.index] : undefined;
  const openMatch = openPill?.match;
  const cardId = `${baseId}-card`;

  return (
    <div ref={rootRef} className={styles.formPills}>
      {pills.map((pill, i) => {
        const cls = `${styles.formPill} ${variantClass(pill.variant)}`;
        if (!pill.match) {
          return (
            <span key={i} className={cls} title={resultLabel(pill.variant)}>
              {pill.letter}
            </span>
          );
        }
        const m = pill.match;
        const isOpen = open?.index === i;
        return (
          <Link
            key={m.id}
            href={buildMatchHref({ id: Number(m.id), home_name: m.home_name, away_name: m.away_name })}
            prefetch={false}
            rel="nofollow"
            className={`${cls} ${styles.formPillLink}`}
            aria-label={describe(m, pill.variant)}
            aria-describedby={isOpen ? cardId : undefined}
            data-testid="form-pill-link"
            onPointerDown={(e) => {
              pointerType.current = e.pointerType;
              openAtDown.current = isOpen;
            }}
            onPointerEnter={(e) => {
              if (e.pointerType === 'mouse') openAt(i, e.currentTarget);
            }}
            onPointerLeave={(e) => {
              if (e.pointerType === 'mouse') scheduleClose();
            }}
            onFocus={(e) => openAt(i, e.currentTarget)}
            onBlur={scheduleClose}
            onClick={(e) => {
              // Dokunmatik: ilk dokunuş kartı açar, ikinci (kart açıkken) maça gider. Klavye (Enter) doğrudan gider.
              if (e.detail === 0) return; // klavye
              if (pointerType.current !== 'mouse' && pointerType.current !== '' && !openAtDown.current) {
                e.preventDefault();
                openAt(i, e.currentTarget);
              }
            }}
          >
            {pill.letter}
          </Link>
        );
      })}
      {open && openMatch && typeof document !== 'undefined'
        ? createPortal(
            <FormCard
              ref={cardRef}
              id={cardId}
              match={openMatch}
              teamId={teamId}
              pos={open.pos}
              resultText={resultLabel(openPill!.variant)}
              resultClass={variantClass(openPill!.variant)}
              venueText={formPillOpponent(openMatch, teamId).isHome ? t('formCard.home') : t('formCard.away')}
              dateText={formShortDate(openMatch.date, locale)}
              competition={leagueNameById(openMatch.competition_id, openMatch.competition_name, tl)}
              onMouseEnter={cancelClose}
              onMouseLeave={scheduleClose}
            />,
            document.querySelector('[data-app-root]') ?? document.body,
          )
        : null}
    </div>
  );
}

type CardProps = {
  id: string;
  match: FormPillMatch;
  teamId: string | number;
  pos: Pos;
  resultText: string;
  resultClass: string;
  venueText: string;
  dateText: string;
  competition: string;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
};

const FormCard = ({ ref, ...p }: CardProps & { ref: React.Ref<HTMLDivElement> }) => {
  const opp = formPillOpponent(p.match, p.teamId);
  return (
    <div
      ref={ref}
      id={p.id}
      role="tooltip"
      className={styles.card}
      style={{ left: p.pos.left, top: p.pos.top, width: `min(${FORM_CARD_WIDTH}px, calc(100vw - 16px))`, ...(p.pos.above ? { transform: 'translateY(-100%)' } : {}) }}
      onMouseEnter={p.onMouseEnter}
      onMouseLeave={p.onMouseLeave}
      data-testid="form-pill-card"
    >
      <Link
        href={buildMatchHref({ id: Number(p.match.id), home_name: p.match.home_name, away_name: p.match.away_name })}
        prefetch={false}
        rel="nofollow"
        className={styles.cardLink}
        tabIndex={-1}
      >
        <span className={styles.cardTop}>
          {opp.logo ? (
            <TeamLogo src={opp.logo} alt="" className={styles.cardLogo} width={20} height={20} />
          ) : (
            <span className={styles.cardLogoPh} aria-hidden="true">
              {opp.name.charAt(0)}
            </span>
          )}
          <span className={styles.cardOpp}>{opp.name}</span>
          <span className={styles.cardVenue}>{p.venueText}</span>
          <span className={`${styles.cardScore} ${p.resultClass}`}>{opp.score || '—'}</span>
        </span>
        <span className={styles.cardMeta}>
          <span>{p.resultText}</span>
          {p.dateText ? <span>· {p.dateText}</span> : null}
          {p.competition ? <span className={styles.cardComp}>· {p.competition}</span> : null}
        </span>
      </Link>
    </div>
  );
};
