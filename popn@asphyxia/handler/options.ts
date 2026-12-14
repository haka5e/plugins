/**
 * High Cheers play options in the WebUI: the profile's own options, the options saved per chart, and the
 * server-wide defaults used when a card has saved neither.
 *
 * The game keeps the same 21 options in three places (popn.dll table 0x7d4100):
 *   - the profile (`player.read` -> option, saved by `player.write`), kept in params v29
 *   - per chart (`player.read_option` -> option, saved by `write_music` with is_option_save), kept in scores v29
 *   - nothing saved yet: the plugin's defaults, or the ones set on the "option defaults" page
 *
 * The WebUI shows 17 of them, grouped as on the game's option screen. The four net battle obstruction options
 * (ojama_0, ojama_1, forever_0, forever_1) are not shown and cannot be set here: High Cheers has no option
 * screen for them (see usaneko.ts OJAMA_OPTIONS).
 */
import * as utils from './utils';

export interface OptionField {
    name: string,
    type: 's8' | 'u8' | 's16' | 'bool',
    label: string,
    /** the section of the page */
    group: string,
    /**
     * how the page edits it: 'speed' (x1.0 - x10.0, stored as 10 - 100), 'toggle', 'choice' (one of `choices`),
     * 'number' (a stepper, `step` at a time, shown with `unit`)
     */
    control: 'speed' | 'toggle' | 'choice' | 'number',
    min: number,
    max: number,
    step?: number,
    unit?: string,
    /** names of the values 0, 1, 2, ... */
    choices?: string[],
    /** what each value does (official guide), shown when pointing at it */
    choiceHints?: string[],
    /** a value that only counts while this toggle is on (shown on the toggle's row) */
    pairOf?: string,
    /** the value that means "not set" (the game picks), shown as Default */
    unset?: number,
    hint?: string,
    /** the option screen's picture (option_t_j.ifs, prepared by Asset Update into playshare/option/) */
    icon?: string,
    /** the value's picture drawn inside the icon: `${valueIcon}${value}` (long pop counts 0 = ON) */
    valueIcon?: string,
    valueIconInvert?: boolean,
    /** shown on its own below the sections */
    bottom?: boolean,
}

/**
 * The game's obstruction ("ojama") items, numbered as in its table (popn.dll 0x4e1038, 74 rows of 0x50 bytes:
 * the effect values, then the name). They come from net battle; High Cheers has no option screen for them,
 * but a profile that has one keeps getting it in normal play. 1 (HI-SPEED x2) makes the notes scroll twice as
 * fast while the bar lines keep the normal speed. Kept for reference: the WebUI does not offer them.
 */
export const OJAMA_NAMES = [
    'OFF', 'HI-SPEED(x2)', 'HI-SPEED(x4)', '強制ハーフスピード', '強制LOW-SPEED', 'バラバラスピード',
    'ミニポップ君', 'ファットポップ君', 'ビートポップ君', 'しろポップ君', 'バラバラポップ君', 'キャラクターポップ君',
    'ドキドキポップ君', '色々ポップ君', 'ナゾイロポップ君', 'くるくるポップ君', 'SUDDEN', 'HIDDEN', 'HIDDEN+SUDDEN',
    'ランダムHID+SUD', '上下プレス', '左右プレス', '上下プレス＆プレス', '左右プレス＆プレス', '上下さかさま',
    '爆走(SPIRAL)', '爆走(CIRCLE)', 'カエルポップ君', '色々爆走', 'EXCITE', 'HARD', 'もっとHARD', 'DANGER',
    'GOODがBADに!!', 'COOL or BAD!!', 'ロスト', 'パニック', '縦分身', '横分身', 'ふわふわ判定ライン',
    '超ふわふわ判定ライン', 'ファット判定ライン', 'にせポップ君の嵐', 'ポップ君の竜巻', '地震でぐらぐら', 'ダーク',
    'ラブリー', 'ダンス', 'ボンバー', 'オジャミックス', '道連れ', 'リフレクション', 'ランダム',
    '全員グルーヴゲージ満タン', '全員グルーヴゲージ０', '全員オジャマゲージ満タン', '全員オジャマゲージ０', 'カーニバル',
    'ミクロポップ君', 'ＱＭＡ', '色々バラバラポップ君', 'ものまね', 'ツインビー', 'ズームポップ君', 'エレビッツ', 'クロス',
    'カレー', 'ｊｕｂｅａｔ', 'トリック', 'スライド', '交互プレス', 'ファットポップ君Ｘ', 'ポップ君の竜巻Ｗ',
    'にせポップ君のやや嵐',
];
const OJAMA_FIELDS = ['ojama_0', 'ojama_1', 'forever_0', 'forever_1'];

// Names, explanations and ranges as in the official guide (p.eagate.573.jp/game/popn/popn29/howto/most.html, options),
// values as on the option screen's icons (option_t_j.ifs: icon_po*, icon_ra*, icon_ga*, icon_j*, icon_se*, icon_lo*).
// POP-KUN 4 / 5 (CHARA-P 1P / 2P) and GAUGE 4 (EXTRA, extra stage only) are left out: not chosen on the option screen.
const POPKUN = { names: ['NORMAL', 'BEAT POP', 'CHARA POP (YOU)', 'CHARA POP (RIVAL)'], hints: ['The usual pop-kun', 'beatmania style pop-kun', 'Pop-kun becomes your character icon', "Pop-kun becomes the song's character icon"] };
const RANDOM = { names: ['OFF', 'MIRROR', 'RANDOM', 'S-RANDOM'], hints: ['No change', 'Lanes flipped left to right', 'Lanes shuffled', 'Lanes shuffled heavily'] };
const GAUGE = { names: ['NORMAL', 'EASY', 'HARD', 'DANGER'], hints: ['The usual groove gauge', 'BAD drains the gauge less. Clear medals become special medals', 'BAD drains the gauge more', 'A single BAD empties the gauge'] };
const JUDGE = { names: ['OFF', 'TIMING', 'LOST', 'PANIC'], hints: ['The usual judgement display', 'Detailed judgements (FAST / SLOW)', 'The judgement display disappears', 'The judgement display misleads'] };
const GUIDE_SE = { names: ['OFF', 'TAMBOURINE', 'CLAP', 'RIM'], hints: ['No sound', 'A tambourine on each hit, matching the judgement', 'A clap on each hit, matching the judgement', 'A rim shot on each hit, matching the judgement'] };

// in the order the page shows them (SIMPLE OPTION, then FULL OPTION)
export const OPTION_FIELDS: OptionField[] = [
    { name: 'hispeed', type: 's16', label: 'HI-SPEED', group: 'SIMPLE OPTION', control: 'speed', min: 10, max: 100, step: 1, icon: 'base_op_hisp', hint: 'How fast pop-kun falls (1.0 - 10.0)' },
    { name: 'popkun', type: 'u8', label: 'POP-KUN', group: 'SIMPLE OPTION', control: 'choice', min: 0, max: 3, choices: POPKUN.names, choiceHints: POPKUN.hints, icon: 'base_op_pop', valueIcon: 'icon_po', hint: "Pop-kun's look" },
    { name: 'gauge_type', type: 's8', label: 'GAUGE', group: 'SIMPLE OPTION', control: 'choice', min: 0, max: 3, choices: GAUGE.names, choiceHints: GAUGE.hints, icon: 'base_op_gauge', valueIcon: 'icon_ga', hint: 'Groove gauge difficulty' },
    { name: 'guide_se', type: 's8', label: 'GUIDE SE', group: 'SIMPLE OPTION', control: 'choice', min: 0, max: 3, choices: GUIDE_SE.names, choiceHints: GUIDE_SE.hints, icon: 'base_op_gse', valueIcon: 'icon_se', hint: 'A sound on each hit, matching the judgement' },
    { name: 'guide_se_vol', type: 'u8', label: 'GUIDE SE VOLUME', group: 'SIMPLE OPTION', control: 'number', min: 1, max: 5, step: 1, icon: 'base_op_gvol', hint: '1 - 5' },
    { name: 'judge_ad', type: 's8', label: 'JUDGE ADJUST', group: 'FULL OPTION', control: 'number', min: -128, max: 127, step: 1, icon: 'base_op_juad', hint: 'Many FAST: minus. Many SLOW: plus' },
    { name: 'long_pop', type: 's8', label: 'LONG POP', group: 'FULL OPTION', control: 'toggle', min: 0, max: 1, icon: 'base_op_long', valueIcon: 'icon_lo', valueIconInvert: true, hint: 'Off: long pop-kun become normal pop-kun' },
    { name: 'judge', type: 'u8', label: 'JUDGE+', group: 'FULL OPTION', control: 'choice', min: 0, max: 3, choices: JUDGE.names, choiceHints: JUDGE.hints, icon: 'base_op_jud', valueIcon: 'icon_j', hint: 'How judgements are shown' },
    { name: 'randmir', type: 's8', label: 'RANDOM', group: 'FULL OPTION', control: 'choice', min: 0, max: 3, choices: RANDOM.names, choiceHints: RANDOM.hints, icon: 'base_op_ran', valueIcon: 'icon_ra', hint: 'Changes the lanes pop-kun fall in' },
    { name: 'hidden', type: 'bool', label: 'HIDDEN', group: 'FULL OPTION', control: 'toggle', min: 0, max: 1, icon: 'base_op_hid', hint: 'Hides where pop-kun fall (-70 - +220)' },
    { name: 'hidden_rate', type: 's16', label: 'HIDDEN range', group: 'FULL OPTION', control: 'number', min: -70, max: 220, step: 1, pairOf: 'hidden' },
    { name: 'sudden', type: 'bool', label: 'SUDDEN', group: 'FULL OPTION', control: 'toggle', min: 0, max: 1, icon: 'base_op_sud', hint: 'Hides where pop-kun appear (-200 - +90)' },
    { name: 'sudden_rate', type: 's16', label: 'SUDDEN range', group: 'FULL OPTION', control: 'number', min: -200, max: 90, step: 1, pairOf: 'sudden' },
    { name: 'lift', type: 'bool', label: 'LIFT', group: 'FULL OPTION', control: 'toggle', min: 0, max: 1, icon: 'base_op_lift', hint: 'Height of the judgement line (-200 - 0)' },
    { name: 'lift_rate', type: 's16', label: 'LIFT height', group: 'FULL OPTION', control: 'number', min: -200, max: 0, step: 1, pairOf: 'lift' },
    { name: 'roof', type: 's16', label: 'ROOF', group: 'FULL OPTION', control: 'number', min: 0, max: 400, step: 1, icon: 'base_op_roof', hint: 'Height where pop-kun appear (0 - +400)' },
    { name: 'full_setting', type: 'bool', label: 'Open on FULL OPTION', group: '', control: 'toggle', min: 0, max: 1, hint: 'The option screen opens on the FULL OPTION tab', bottom: true },
];

/** What a High Cheers card got before anything was set (the values read_option used to fall back to). */
export const BUILTIN_DEFAULTS: { [name: string]: number } = {
    hispeed: 10, popkun: 0, hidden: 0, hidden_rate: -1, sudden: 0, sudden_rate: -1, randmir: 0, gauge_type: 0,
    ojama_0: 0, ojama_1: 0, forever_0: 0, forever_1: 0, full_setting: 1, judge: 1, guide_se: 0, guide_se_vol: 3,
    lift: 0, lift_rate: 0, judge_ad: 0, roof: 0, long_pop: 1,
};

interface DefaultsDoc { collection: 'option_defaults', values: { [name: string]: number } }

/** The server-wide defaults set on the WebUI page; empty when none were set (then the plugin keeps its own). */
export const readDefaults = async (): Promise<{ [name: string]: number }> => {
    const doc = await DB.FindOne<DefaultsDoc>({ collection: 'option_defaults' });
    // an obstruction saved by an older version of the page is not used: the page no longer shows it
    return _.omit((doc && doc.values) || {}, OJAMA_FIELDS);
};

/** Only known fields, as whole numbers inside the field's range. */
const clean = (values: any, names?: string[]): { [name: string]: number } => {
    const out: { [name: string]: number } = {};
    for (const field of OPTION_FIELDS) {
        if (names && names.indexOf(field.name) < 0) continue;
        const raw = values ? values[field.name] : undefined;
        if (raw === undefined || raw === null || raw === '') continue;
        let value = field.type == 'bool' ? (raw === true || raw === 'true' || raw === 'on' || Number(raw) === 1 ? 1 : 0) : Math.round(Number(raw));
        if (!Number.isFinite(value)) continue;
        out[field.name] = Math.max(field.min, Math.min(field.max, value));
    }
    return out;
};

const VERSION = 'v29';
const hasOptions = (score: any): boolean => !!(score && score.options && Object.keys(_.omit(score.options, OJAMA_FIELDS)).length);
const chartKey = (music: any, sheet: any): string | undefined => {
    const m = Math.round(Number(music)), s = Math.round(Number(sheet));
    return Number.isInteger(m) && m >= 0 && Number.isInteger(s) && s >= 0 && s <= 3 ? `${m}:${s}` : undefined;
};

// ---- the game's copy during a credit ------------------------------------------------------------------------
// The game reads the options once (player.read for the profile, read_option for a chart) and sends back what it
// holds at the end (write_music with is_option_save, player.write). A change made on the WebUI in between would be
// overwritten by that older copy. So the plugin remembers what the game was given and what the WebUI changed after
// that: a value the game sends back unchanged gives way to the WebUI's; one changed in the game too stays the game's.
const PROFILE = 'profile';
const ALL_CHARTS = 'chart:*';
let order = 0;
interface Noted { seq: number, values: { [name: string]: number | undefined } }
const credits = new Map<string, { given: Map<string, Noted>, edited: Map<string, Noted> }>();

/**
 * What the game was given: `scope` is 'profile' (player.read, a new credit: every profile value, options and
 * customize) or a chart, 'music:sheet' (read_option).
 */
export const noteGiven = (refid: string, scope: string, values: { [name: string]: any }): void => {
    if (scope == PROFILE) credits.delete(refid);
    if (!credits.has(refid)) credits.set(refid, { given: new Map(), edited: new Map() });
    const picked: { [name: string]: number } = {};
    for (const name of Object.keys(values)) {
        const value = typeof values[name] == 'boolean' ? Number(values[name]) : values[name];
        if (typeof value == 'number' && Number.isFinite(value)) picked[name] = value;
    }
    credits.get(refid).given.set(scope, { seq: ++order, values: picked });
};

/**
 * WebUI: saves profile values of a card (options, decorations, play customize) without touching the rest of its
 * profile, and keeps them over the game's copy if the card is playing (player.write at the end of the credit).
 */
export const saveProfileFields = (refid: string, values: { [name: string]: number }): Promise<void> =>
    utils.withLock(refid, async () => {
        await DB.Upsert(refid, { collection: 'params', version: VERSION } as any, { $set: _.mapKeys(values, (_value, name) => `params.${name}`) } as any);
        noteWebEdit(refid, PROFILE, values);
    });

/** A WebUI change (`undefined` = the chart's own value was deleted). Nothing to do when the card is not playing. */
const noteWebEdit =(refid: string, scope: string, values: { [name: string]: number | undefined }): void => {
    const credit = credits.get(refid);
    if (!credit) return;
    const earlier = credit.edited.get(scope);
    credit.edited.set(scope, { seq: ++order, values: { ...(earlier ? earlier.values : {}), ...values } });
};
const CLEARED = (): { [name: string]: undefined } => _.fromPairs(OPTION_FIELDS.map((field) => [field.name, undefined]));

/** The options the game sends back for `scope`, with the WebUI changes made since it read them put back in. */
export const withWebEdits = (refid: string, scope: string, incoming: { [name: string]: any }): { [name: string]: any } => {
    const credit = credits.get(refid);
    const given = credit && credit.given.get(scope);
    if (!given) return incoming;
    const edits = [credit.edited.get(scope), scope == PROFILE ? undefined : credit.edited.get(ALL_CHARTS)]
        .filter((edit) => edit && edit.seq > given.seq).sort((a, b) => a.seq - b.seq);
    const out = { ...incoming };
    for (const edit of edits) {
        for (const name of Object.keys(edit.values)) {
            const sent = incoming[name];
            if (sent !== undefined && sent !== null && given.values[name] !== undefined && Number(sent) !== given.values[name]) continue;
            if (edit.values[name] === undefined) delete out[name]; else out[name] = edit.values[name];
        }
    }
    return out;
};

/** WebUI: the field list, the built-in defaults and the server-wide defaults. */
export const getFields = async (_data: any, send?: WebUISend) => {
    send?.json({ fields: OPTION_FIELDS, builtin: _.omit(BUILTIN_DEFAULTS, OJAMA_FIELDS), defaults: await readDefaults() });
};

/** WebUI: one card's profile options and how many charts have their own. */
export const getProfileOptions = async (data: any, send?: WebUISend) => {
    const refid = String(_.get(data, 'refid', '')).trim();
    if (!refid) return send?.json({ ok: false });
    const params = await utils.readParams(refid, VERSION);
    const defaults = { ...BUILTIN_DEFAULTS, ...(await readDefaults()) };
    const profile: { [name: string]: number } = {};
    const saved: string[] = [];
    for (const field of OPTION_FIELDS) {
        const value = params.params[field.name];
        if (value !== undefined && value !== null) saved.push(field.name);
        profile[field.name] = value !== undefined && value !== null ? Number(value) : defaults[field.name];
    }
    send?.json({ ok: true, profile, saved });
};

/** WebUI: save the profile options of one card (what the game shows and saves at the end of a credit). */
export const saveProfileOptions = async (data: any, send?: WebUISend) => {
    const refid = String(_.get(data, 'refid', '')).trim();
    const values = clean(_.get(data, 'values'));
    if (!refid || !Object.keys(values).length) return send?.json({ ok: false });
    await saveProfileFields(refid, values);
    send?.json({ ok: true });
};

/**
 * WebUI: every chart of one card that has options of its own, with them. A converted card also lists the
 * charts whose options came from Jam&Fizz (`from: 'v28'`): the game keeps using those until the chart gets
 * options of its own in High Cheers.
 */
export const listChartOptions = async (data: any, send?: WebUISend) => {
    const refid = String(_.get(data, 'refid', '')).trim();
    if (!refid) return send?.json({ ok: false });
    const params = await utils.readParams(refid, VERSION);
    const own = await utils.readScores(refid, VERSION, true);
    const charts: { music: number, sheet: number, from: string, options: { [name: string]: number } }[] = [];
    for (const [key, score] of Object.entries<any>(own.scores || {})) {
        if (!hasOptions(score)) continue;
        const [music, sheet] = key.split(':').map(Number);
        charts.push({ music, sheet, from: VERSION, options: clean(score.options) });
    }
    if (params.params.m39_converted_from == 'v28') {
        const carried = await utils.readScores(refid, 'v28', true);
        for (const [key, score] of Object.entries<any>(carried.scores || {})) {
            if (!hasOptions(score) || hasOptions(own.scores[key])) continue;
            const [music, sheet] = key.split(':').map(Number);
            charts.push({ music, sheet, from: 'v28', options: clean(score.options) });
        }
    }
    send?.json({ ok: true, charts });
};

/**
 * The scores that hold a chart's options: High Cheers' own, or (`from` 'v28', a converted card only) the
 * Jam&Fizz record the options were carried over from. Changing those changes them in Jam&Fizz as well.
 */
const optionSource = async (refid: string, from: any): Promise<string | undefined> => {
    if (from != 'v28') return VERSION;
    const params = await utils.readParams(refid, VERSION);
    return params.params.m39_converted_from == 'v28' ? 'v28' : undefined;
};

/**
 * WebUI: the options of one chart that already has a record (all shown fields; an obstruction the game saved
 * there is kept). A chart never played has no record to keep them in: the game saves options with a play.
 */
export const saveChartOptions = async (data: any, send?: WebUISend) => {
    const refid = String(_.get(data, 'refid', '')).trim();
    const key = chartKey(_.get(data, 'music'), _.get(data, 'sheet'));
    const values = clean(_.get(data, 'values'));
    if (!refid || !key || !Object.keys(values).length) return send?.json({ ok: false });
    const version = await optionSource(refid, _.get(data, 'from'));
    if (!version) return send?.json({ ok: false });
    const saved = await utils.withLock(refid, async () => {
        const scores = await utils.readScores(refid, version, true);
        if (!scores.scores[key]) return false;
        scores.scores[key].options = { ...(scores.scores[key].options || {}), ...values };
        await utils.writeScores(refid, version, scores);
        noteWebEdit(refid, key, values);
        return true;
    });
    send?.json(saved ? { ok: true } : { ok: false, error: 'not-played' });
};

/**
 * WebUI: forget the options of the given charts (`charts`: [{ music, sheet, from }]), or of every chart
 * (`all`, High Cheers' own and the carried over ones). Those charts use the profile options again.
 */
export const clearChartOptions = async (data: any, send?: WebUISend) => {
    const refid = String(_.get(data, 'refid', '')).trim();
    if (!refid) return send?.json({ ok: false });
    const changed = await utils.withLock(refid, () => clearCharts(refid, data));
    send?.json(changed === undefined ? { ok: false } : { ok: true, changed });
};

/** clearChartOptions without the lock: how many charts lost their options, undefined when none was asked for. */
const clearCharts = async (refid: string, data: any): Promise<number | undefined> => {
    const all = _.get(data, 'all') === true;
    const picked: { [version: string]: Set<string> } = {};
    for (const chart of _.isArray(_.get(data, 'charts')) ? _.get(data, 'charts') : []) {
        const key = chartKey(_.get(chart, 'music'), _.get(chart, 'sheet'));
        const version = await optionSource(refid, _.get(chart, 'from'));
        if (!key || !version) continue;
        (picked[version] = picked[version] || new Set()).add(key);
    }
    if (all) {
        picked[VERSION] = picked[VERSION] || new Set();
        const carried = await optionSource(refid, 'v28');
        if (carried) picked[carried] = picked[carried] || new Set();
    }
    if (!Object.keys(picked).length) return undefined;
    let changed = 0;
    for (const version of Object.keys(picked)) {
        const scores = await utils.readScores(refid, version, true);
        let here = 0;
        for (const key of Object.keys(scores.scores || {})) {
            const score = scores.scores[key];
            if (!score || !score.options || !(all || picked[version].has(key))) continue;
            delete score.options;
            here++;
        }
        if (here) await utils.writeScores(refid, version, scores);
        changed += here;
    }
    if (all) noteWebEdit(refid, ALL_CHARTS, CLEARED());
    else for (const keys of Object.values(picked)) for (const key of keys) noteWebEdit(refid, key, CLEARED());
    return changed;
};

/**
 * WebUI (older page): change the options saved per chart, for every chart of one card.
 *   mode 'set'   the given fields get the given values on every chart that has its own options
 *   mode 'clear' every chart forgets its own options (the profile options apply again)
 */
export const applyChartOptions = async (data: any, send?: WebUISend) => {
    const refid = String(_.get(data, 'refid', '')).trim();
    const mode = String(_.get(data, 'mode', ''));
    if (!refid || (mode != 'set' && mode != 'clear')) return send?.json({ ok: false });
    if (mode == 'clear') return clearChartOptions({ refid, all: true }, send);
    const values = clean(_.get(data, 'values'), _.isArray(_.get(data, 'fields')) ? _.get(data, 'fields') : undefined);
    if (!Object.keys(values).length) return send?.json({ ok: false });
    const changed = await utils.withLock(refid, async () => {
        const scores = await utils.readScores(refid, VERSION, true);
        let count = 0;
        for (const key of Object.keys(scores.scores || {})) {
            const score = scores.scores[key];
            if (!hasOptions(score)) continue;
            Object.assign(score.options, values);
            noteWebEdit(refid, key, values);
            count++;
        }
        if (count) await utils.writeScores(refid, VERSION, scores);
        return count;
    });
    send?.json({ ok: true, changed });
};

/** WebUI: the server-wide defaults (mode 'reset' goes back to the plugin's own). */
export const saveDefaults = async (data: any, send?: WebUISend) => {
    if (String(_.get(data, 'mode', '')) == 'reset') {
        await DB.Remove({ collection: 'option_defaults' });
        return send?.json({ ok: true });
    }
    const values = clean(_.get(data, 'values'));
    if (!Object.keys(values).length) return send?.json({ ok: false });
    await DB.Upsert<DefaultsDoc>({ collection: 'option_defaults' }, { collection: 'option_defaults', values });
    send?.json({ ok: true });
};
