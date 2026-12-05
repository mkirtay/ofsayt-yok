export interface NewsItem {
  id: string;
  title: string;
  url: string;
  source: string;
  publishedAt: string;
  summary?: string;
  content?: string;
  image?: string;
  /** AI haberi: öne çıkan maddeler (3–5). */
  keyPoints?: string[];
  /** AI haberi: yazımda kullanılan kaynaklar (RSS haberleri + web araması). */
  sources?: { name: string; url: string }[];
  /** Haber Claude ile kaynaklardan derlendi (detay sayfasında not gösterilir). */
  ai?: boolean;
}

export interface MatchEvent {
  id: number;
  player: {
    id: number;
    name: string;
  };
  time: number;
  event: string;
  sort: number;
  info: string | null;
  /** Sportmonks `addition` — VAR kararı ("Penalty awarded", "Goal disallowed"…) burada gelir, `info`'da değil. */
  addition?: string | null;
  is_home: boolean;
  is_away: boolean;
  /**
   * Sportmonks `related_player_*` — golde asist yapan, oyuncu değişikliğinde OYUNDAN ÇIKAN (girişte `player` = giren).
   * Aynı `events` include'undan; ek istek yok. Yoksa alan hiç yok.
   */
  related_player?: { id: number; name: string };
  /** VAR / hakem kararıyla geri alınan olay (iptal edilen kart vb.); kadro ikonlarında sayılmaz. */
  rescinded?: true;
}

export interface LineupPlayer {
  team_id: string;
  id: string;
  name: string;
  substitution: string; // "0" = starter, "1" = substitute
  shirt_number: string;
  /** "GK" | "DF" | "MF" | "FW" — API'den geliyor */
  position?: string;
  photo?: string;
  /** Uyruk bayrağı (küçük PNG URL'si) + ülke adı; veri yoksa yok. */
  nationality?: { name?: string; flag?: string };
  /** Kısa ayrıntılı mevki kodu (GK, RB, CM, ST …); ayrıntılı id yoksa kaba GK/DF/MF/FW. */
  pos_code?: string;
  /** Maç sonrası oyuncu reytingi (Sportmonks type 118, 0-10). Oynamayan yedekte / veri yoksa `undefined` — UI asla "0" göstermemeli. */
  rating?: number;
  /** Sportmonks `formation_field` "satır:sütun" — satır 1 = kaleci, artan satır = ileri hat. Yalnızca ilk 11'de dolu. */
  formation_row?: number;
  formation_col?: number;
  /** Kaptan (Sportmonks `lineups.details` type 40 = true). Yalnızca true iken var. */
  captain?: true;
  /** Bu maçtaki oyuncu istatistikleri (`lineups.details`); yalnız gelen (sıfır olmayan) alanlar. Maç öncesi / veri yoksa yok. */
  match_stats?: PlayerMatchStats;
  /** Reytingin kategori katkıları (Sportmonks type 172863); hepsi 0 ise / veri yoksa yok. */
  rating_breakdown?: PlayerRatingBreakdown;
}

/**
 * Oyuncunun maç istatistikleri — Sportmonks `lineups.details` (tür kimlikleri `sportmonksKatman2Mapper.LINEUP_STAT_TYPE_IDS`).
 * Sportmonks sıfır değerleri göndermez: alan yoksa "0 / bilinmiyor" — UI yalnız var olanları gösterir.
 */
export interface PlayerMatchStats {
  minutes?: number;
  touches?: number;
  passes?: number;
  passesAccurate?: number;
  keyPasses?: number;
  shots?: number;
  shotsOnTarget?: number;
  bigChancesCreated?: number;
  bigChancesMissed?: number;
  dribbles?: number;
  dribblesWon?: number;
  duels?: number;
  duelsWon?: number;
  aerialsWon?: number;
  tackles?: number;
  interceptions?: number;
  clearances?: number;
  recoveries?: number;
  possessionLost?: number;
  fouls?: number;
  foulsDrawn?: number;
  saves?: number;
  /** Ceza sahası içinden gelen şutta kurtarış (saves'in alt kümesi). */
  savesInsideBox?: number;
  /** Kaleci: yuvadan çıkıp havadan gelen topu kontrol etme (good-high-claim). */
  highClaims?: number;
  /** Kaleci: yumrukla uzaklaştırma. */
  punches?: number;
  /** Kaleci: yenilen gol (kaleci sahadayken). */
  goalsConceded?: number;
  crosses?: number;
  crossesAccurate?: number;
  longBalls?: number;
  longBallsWon?: number;
  offsides?: number;
}

/** Reytingin kategori katkıları (+/−, reyting puanı cinsinden). Yalnız sıfır olmayanlar. */
export interface PlayerRatingBreakdown {
  attacking?: number;
  passing?: number;
  defending?: number;
  duels?: number;
  possession?: number;
  goalkeeping?: number;
  discipline?: number;
}

export interface LineupTeam {
  team: {
    id: string;
    name: string;
  };
  players: LineupPlayer[];
}

export interface MatchLineupData {
  lineup: {
    home: LineupTeam;
    away: LineupTeam;
  };
  /**
   * Sportmonks metadata type 572 (`lineup confirmed`): false → kulüplerin açıklamadığı, tahmini kadro ("Muhtemel 11");
   * true → resmî. Bilinmiyorsa null (eski sağlayıcı / alan gelmedi).
   */
  confirmed?: boolean | null;
  /**
   * Kaynak: yoksa maçın `lineups` include'u; `'predicted'` → `lineups` boşken Sportmonks `predictedLineups` yedeği
   * (bkz. services/sportmonks/predictedLineups.ts) — her zaman tahmini, yalnız başlamamış maçta gösterilir.
   */
  source?: 'predicted';
}

export interface MatchStatsData {
  yellow_cards?: string;
  red_cards?: string;
  substitutions?: string | null;
  possesion?: string;
  free_kicks?: string | null;
  goal_kicks?: string | null;
  throw_ins?: string | null;
  offsides?: string | null;
  corners?: string | null;
  shots_on_target?: string | null;
  shots_off_target?: string | null;
  attempts_on_goal?: string | null;
  saves?: string | null;
  fauls?: string | null;
  treatments?: string | null;
  penalties?: string | null;
  shots_blocked?: string | null;
  dangerous_attacks?: string | null;
  attacks?: string | null;
}
