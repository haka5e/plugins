/**
 * Play statistics and server-wide rankings, from what this server itself has seen.
 *
 * Per card and version (collection 'stats'): credits played in total and today, consecutive days,
 * the last songs played, which characters were used and the songs played per day (the last 8 days).
 * From all cards together: the most played songs (all time and the last 7 days) and the most used
 * characters. The game shows these where the official server showed its own numbers.
 */

export interface PlayStats {
    collection: 'stats',
    version: string,
    total: number,
    today: number,
    lastDate: string,          // YYYY-MM-DD of the last credit
    consecutive: number,
    totalDays?: number,        // days with at least one credit
    prevDate?: string,         // the play day before lastDate
    latest: number[],          // newest first
    chara: { [id: string]: number },
    days: { [date: string]: { [music: string]: number } },
}

const KEEP_LATEST = 10;
const KEEP_DAYS = 8;

const dateOf = (d: Date): string => {
    const p = (n: number) => (n < 10 ? '0' : '') + n;
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const today = () => dateOf(new Date());
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return dateOf(d); };

export const readStats = async (refid: string, version: string): Promise<PlayStats> => {
    const s = await DB.FindOne<PlayStats>(refid, { collection: 'stats', version });
    return s || { collection: 'stats', version, total: 0, today: 0, lastDate: '', consecutive: 0, latest: [], chara: {}, days: {} };
};

/** One credit (a profile save at the end of a game). */
export const recordCredit = async (refid: string, version: string, chara?: number) => {
    const s = await readStats(refid, version);
    const t = today();
    if (s.lastDate == t) {
        s.today += 1;
    } else {
        s.consecutive = s.lastDate == daysAgo(1) ? s.consecutive + 1 : 1;
        s.today = 1;
        s.prevDate = s.lastDate;
        s.lastDate = t;
        s.totalDays = (s.totalDays || 0) + 1;
    }
    s.total += 1;
    if (chara !== undefined && chara !== null && chara >= 0) {
        s.chara[String(chara)] = (s.chara[String(chara)] || 0) + 1;
    }
    await DB.Upsert<PlayStats>(refid, { collection: 'stats', version }, s);
};

/** Songs played (one call per song, or all songs of a credit at once). */
export const recordMusic = async (refid: string, version: string, musics: number[]) => {
    const list = musics.filter(m => m !== undefined && m !== null && m >= 0);
    if (!list.length) return;
    const s = await readStats(refid, version);
    const t = today();
    s.latest = [...list.slice().reverse(), ...s.latest].slice(0, KEEP_LATEST);
    s.days[t] = s.days[t] || {};
    for (const m of list) {
        s.days[t][String(m)] = (s.days[t][String(m)] || 0) + 1;
    }
    const oldest = daysAgo(KEEP_DAYS - 1);
    for (const d of Object.keys(s.days)) {
        if (d < oldest) delete s.days[d];
    }
    await DB.Upsert<PlayStats>(refid, { collection: 'stats', version }, s);
};

/**
 * What the profile shows. The credit being played counts already, as on the official server: a card that
 * never saved shows 1 play, 1 today, 1 day in a row (usaneko and later go wrong with 0, see the tutorial
 * notes in bemaniutils).
 */
export const view = (s: PlayStats, latestLength: number) => {
    const t = today();
    const playedToday = s.lastDate == t;
    const latest = s.latest.slice(0, latestLength);
    while (latest.length < latestLength) latest.push(-1);
    return {
        total: s.total + 1,
        today: playedToday ? s.today + 1 : 1,
        consecutive: playedToday ? Math.max(1, s.consecutive) : (s.lastDate == daysAgo(1) ? s.consecutive + 1 : 1),
        latest,
        totalDays: (s.totalDays || 0) + (playedToday ? 0 : 1),
        // days since the last play day (0 when already played today or never)
        interval: (s.lastDate && !playedToday) ? Math.max(0, Math.round((Date.parse(t) - Date.parse(s.lastDate)) / 86400000)) : 0,
    };
};

const top = (counts: Map<number, number>, n: number): number[] =>
    [...counts.entries()].filter(([k, v]) => v > 0).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, n).map(([k]) => k);

/** Most played songs of a version over all cards, all time (from the score records). */
export const hitChart = async (version: string, n: number, maxMusic?: number): Promise<number[]> => {
    const counts = new Map<number, number>();
    for (const doc of await DB.Find<any>(null, { collection: 'scores', version })) {
        for (const key in doc.scores || {}) {
            const music = parseInt(key.split(':')[0], 10);
            if (isNaN(music) || music < 0 || (maxMusic && music > maxMusic)) continue;
            counts.set(music, (counts.get(music) || 0) + (doc.scores[key].cnt || 0));
        }
    }
    return top(counts, n);
};

/** Most played songs of a version over all cards in the last `days` days. */
export const recentChart = async (version: string, n: number, days: number = 7, maxMusic?: number): Promise<number[]> => {
    const counts = new Map<number, number>();
    const oldest = daysAgo(days - 1);
    for (const doc of await DB.Find<PlayStats>(null, { collection: 'stats', version })) {
        for (const d in doc.days || {}) {
            if (d < oldest) continue;
            for (const m in doc.days[d]) {
                const music = parseInt(m, 10);
                if (isNaN(music) || music < 0 || (maxMusic && music > maxMusic)) continue;
                counts.set(music, (counts.get(music) || 0) + doc.days[d][m]);
            }
        }
    }
    return top(counts, n);
};

/** Most used characters of a version over all cards. */
export const popularChara = async (version: string, n: number): Promise<number[]> => {
    const counts = new Map<number, number>();
    for (const doc of await DB.Find<PlayStats>(null, { collection: 'stats', version })) {
        for (const c in doc.chara || {}) {
            counts.set(parseInt(c, 10), (counts.get(parseInt(c, 10)) || 0) + doc.chara[c]);
        }
    }
    return top(counts, n);
};

/** Pad a list of ids to a fixed length with -1. */
export const pad = (list: number[], length: number): number[] => {
    const out = list.slice(0, length);
    while (out.length < length) out.push(-1);
    return out;
};
