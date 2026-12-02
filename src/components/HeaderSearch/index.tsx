import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { HOME_SIDEBAR_LEAGUES } from '@/config/leagues';
import { useTeamSearch } from '@/hooks/useTeamSearch';
import { usePlayerSearch } from '@/hooks/usePlayerSearch';
import { useTranslation } from '@/lib/i18n';
import { resolveSidebarLeagueLogo } from '@/utils/leagueLogo';
import { leagueDisplayName, leagueSearchTerms } from '@/utils/leagueName';
import { normalizeSearchText } from '@/utils/searchText';
import styles from './headerSearch.module.scss';
import TeamLogo from '@/components/TeamLogo';
import { teamHref } from '@/utils/teamUrl';

type Props = {
  onNavigate?: () => void;
  /** Masaüstü başlık: yalnız ikon; tıklayınca sola doğru uzayıp giriş açılır (kapsayıcının tamamına kadar). */
  expandable?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
};

export default function HeaderSearch({ onNavigate, expandable = false, onExpandedChange }: Props) {
  const { t } = useTranslation('match');
  const { t: tl } = useTranslation('leagues');
  const { t: tn } = useTranslation('nav');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(!expandable);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const trimmed = query.trim();
  const { teams, loading: teamsLoading, active } = useTeamSearch(query);
  // Oyuncular 3. harften itibaren (takım/lig 2. harfte başlar); iki istek paralel, gruplar geldikçe dolar.
  const { players, loading: playersLoading } = usePlayerSearch(query);
  const loading = teamsLoading || playersLoading;

  // Ligler yerel listeden anında filtrelenir.
  const leagueHits = useMemo(() => {
    if (!active) return [];
    const q = normalizeSearchText(trimmed);
    // Hem çevrilmiş hem Türkçe yedek ad aranır: "Premier" da "Şampiyonlar" da her iki dilde bulunsun.
    // Katalog ana sayfanın listesiyle aynı (UEFA dahil) — sonuca tıklayınca `?league=` orada çözülüyor.
    return HOME_SIDEBAR_LEAGUES.filter((l) => normalizeSearchText(leagueSearchTerms(l, tl)).includes(q)).slice(0, 4);
  }, [active, trimmed, tl]);

  function setExpandedBoth(next: boolean) {
    setExpanded(next);
    onExpandedChange?.(next);
  }

  // Uzayan mod: boşken dışarı tık / Esc kutuyu ikona geri toplar (yazı varsa açık kalır, Esc yazıyı da siler).
  const queryRef = useRef(query);
  queryRef.current = query;

  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
        if (expandable && !queryRef.current.trim()) {
          setExpanded(false);
          onExpandedChange?.(false);
        }
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      setOpen(false);
      if (expandable) {
        setQuery('');
        setExpanded(false);
        onExpandedChange?.(false);
      }
    }
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [expandable, onExpandedChange]);

  function close() {
    setOpen(false);
    setQuery('');
    if (expandable) setExpandedBoth(false);
    onNavigate?.();
  }

  const empty = active && !loading && teams.length === 0 && players.length === 0 && leagueHits.length === 0;

  return (
    <div
      className={`${styles.wrap} ${expandable ? styles.expandable : ''} ${expandable && expanded ? styles.expanded : ''}`.trim()}
      ref={wrapRef}
      role="search"
    >
      <svg className={styles.icon} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <circle cx="11" cy="11" r="7" />
        <path d="M20 20l-3.5-3.5" />
      </svg>
      {expandable && !expanded ? (
        <button
          type="button"
          className={styles.expandBtn}
          aria-label={tn('search.label')}
          aria-expanded={false}
          onClick={() => {
            setExpandedBoth(true);
            // Giriş, genişleme başlarken odaklanır (disabled/hidden değil → odak hemen alınır).
            requestAnimationFrame(() => inputRef.current?.focus());
          }}
        />
      ) : null}
      <input
        ref={inputRef}
        tabIndex={expandable && !expanded ? -1 : undefined}
        type="search"
        className={styles.input}
        placeholder={tn('search.placeholder')}
        aria-label={tn('search.label')}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        autoComplete="off"
      />
      {open && active ? (
        <div className={styles.panel}>
          {leagueHits.length > 0 && (
            <>
              <div className={styles.groupLabel}>{t('search.leagues')}</div>
              {leagueHits.map((l) => {
                const logo = resolveSidebarLeagueLogo(l);
                return (
                  <Link key={l.id} href={`/?league=${l.id}`} className={styles.hit} onClick={close}>
                    {logo ? <TeamLogo src={logo} alt="" width={18} height={18} className={styles.logo} /> : <span className={styles.logoPh} />}
                    <span>{leagueDisplayName(l, tl)}</span>
                  </Link>
                );
              })}
            </>
          )}
          {teams.length > 0 && (
            <>
              <div className={styles.groupLabel}>{t('search.teams')}</div>
              {teams.map((team) => (
                <Link key={team.id} href={teamHref(team.id, team.name)} className={styles.hit} onClick={close}>
                  {team.logo ? <TeamLogo src={team.logo} alt="" width={18} height={18} className={styles.logo} /> : <span className={styles.logoPh} />}
                  <span>{team.name}</span>
                </Link>
              ))}
            </>
          )}
          {players.length > 0 && (
            <>
              <div className={styles.groupLabel}>{tn('search.players')}</div>
              {players.map((p) => (
                <Link key={p.id} href={`/players/${p.id}`} prefetch={false} className={styles.hit} onClick={close}>
                  {p.photo ? (
                    <TeamLogo src={p.photo} alt="" width={18} height={18} className={`${styles.logo} ${styles.photo}`} />
                  ) : (
                    <span className={`${styles.logoPh} ${styles.photo}`} />
                  )}
                  <span>{p.name}</span>
                </Link>
              ))}
            </>
          )}
          {loading && teams.length === 0 && players.length === 0 && <div className={styles.note}>{t('search.searching')}</div>}
          {empty && <div className={styles.note}>{t('search.noResults')}</div>}
        </div>
      ) : null}
    </div>
  );
}
