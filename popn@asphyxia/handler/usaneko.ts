// BigInt, declared here because the developer mode (--dev) type-checks plugins against an older library.
declare const BigInt: any;
import { AchievementsUsaneko } from "../models/achievements";
import { ExtraData, Phase } from "../models/common";
import * as utils from "./utils";
import * as stats from "./stats";
import * as courseRank from "./course";
import * as playOptions from "./options";
import * as playShare from "./playshare";

export const setRoutes = () => {
    R.Route(`info24.common`, getInfo);
    R.Route(`info.common`, getInfo);
    R.Route(`player24.new`, newPlayer);
    R.Route(`player.new`, newPlayer);
    R.Route(`player24.conversion`, courseRank.conversion(getVersion, conversion));
    R.Route(`player.conversion`, conversion);
    R.Route(`player24.read`, read);
    R.Route(`player.read`, read);
    R.Route(`player24.start`, start);
    R.Route(`player.start`, start);
    R.Route(`player24.buy`, buy);
    R.Route(`player.buy`, buy);
    R.Route(`player24.read_score`, readScore);
    R.Route(`player.read_score`, readScore);
    R.Route(`player24.read_option`, readOption);
    R.Route(`player.read_option`, readOption);
    R.Route(`player24.write_music`, writeScore);
    R.Route(`player.write_music`, writeScore);
    R.Route(`player24.write`, write);
    R.Route(`player.write`, write);
    R.Route(`player24.friend`, friend);
    R.Route(`player.friend`, friend);
    R.Route(`player24.logout`, logout);
    R.Route(`player.logout`, logout);
    R.Route(`player24.write_course`, courseRank.handler(getVersion, true, true));
    R.Route(`player.write_course`, courseRank.handler(getVersion, true, true));
    R.Route(`player24.update_ranking`, courseRank.handler(getVersion, false, true));
    R.Route(`player.update_ranking`, courseRank.handler(getVersion, false, true));
}

const logout = async (_req: EamuseInfo, _data: any, send: EamuseSend): Promise<any> => {
    return send.success();
};

// Tutorial states 0-2 repeat the prompt; 8 is the completed decline state.
const normalizeV28Tutorial = (tutorial: number): number => {
    if (!Number.isFinite(tutorial) || tutorial < 0) return tutorial;
    const state = tutorial % 100;
    return state <= 2 ? Math.floor(tutorial / 100) * 100 + 8 : tutorial;
};

// Jam&Fizz and High Cheers keep the behaviour they were tested with on real cabinets; the
// corrections taken from the bemaniutils comparison apply to usaneko..UniLab (v24-v27) only.
const isModern = (version: string): boolean => version == 'v28' || version == 'v29';

// Daily counters use JST regardless of the host timezone.
const getGameDay = (): string => new Date(Date.now() + 9 * 60 * 60 * 1000)
    .toISOString().slice(0, 10);

/**
 * Return current state of the game (phase, good prices, etc...)
 */
const getInfoCommon = async (req: EamuseInfo) => {
    const result: any = {
        phase: [],
        choco: [],
        goods: [],
        area: [],
    };

    // Phase
    const version = getVersion(req);
    const phaseData = getPhase(version);

    for (const phase of phaseData) {
        result.phase.push({
            event_id: K.ITEM('s16', phase.id),
            phase: K.ITEM('s16', phase.p),
        });
    }

    // Choco
    for (let i = 0; i < 5; ++i) {
        result.choco.push({
            choco_id: K.ITEM('s16', i),
            param: K.ITEM('s32', -1),
        });
    }

    // Goods
    for (let i = 0; i < GAME_MAX_DECO_ID[version]; ++i) {
        let price = 250;
        if (i < 15) {
            price = 30;
        } else if (i < 30) {
            price = 40;
        } else if (i < 45) {
            price = 60;
        } else if (i < 60) {
            price = 80;
        } else if (i < 98) {
            price = 200;
        }

        result.goods.push({
            item_id: K.ITEM('s32', i + 1),
            item_type: K.ITEM('s16', 3),
            price: K.ITEM('s32', price),
            goods_type: K.ITEM('s16', 0),
        });
    }

    // Area
    if(version == 'v24') {
        for (let i = 0; i < 16; ++i) {
            result.area.push({
                area_id: K.ITEM('s16', i),
                end_date: K.ITEM('u64', BigInt(0)),
                medal_id: K.ITEM('s16', i),
                is_limit: K.ITEM('bool', 0),
            });
        }
    }

    // Course ranking: needs the official ranking courses (which songs, which weeks); not sent

    // Most used characters and most played songs, over every card of this server
    if (!isModern(version)) {
        result.popular = (await stats.popularChara(version, 20)).map((chara, i) => ({
            rank: K.ITEM('s16', i + 1),
            chara_num: K.ITEM('s16', chara),
        }));
        result.popular_music = (await stats.hitChart(version, 500, GAME_MAX_MUSIC_ID[version])).map(music => ({
            music_num: K.ITEM('s16', music),
        }));
    }
    if (version == 'v29') {
        // the "popular" category of the character select (popn.dll 0x50280); every field is required
        result.popular = (await stats.popularChara(version, 20)).map((chara, i) => ({
            rank: K.ITEM('s16', i + 1),
            chara_num: K.ITEM('s16', chara),
        }));
        // songs the game keeps locked unless the server lists them (music flag 0x20000, popn.dll 0x94210)
        if (U.GetConfig("enable_force_unlock")) {
            result.license_music = K.ARRAY('s16', LICENSE_MUSIC_V29);
        }
    }

    return result;
}

const getInfo = async (req: EamuseInfo, data: any, send: EamuseSend): Promise<any> => {
    return send.object(await getInfoCommon(req));
}

const start = async (req: EamuseInfo, data: any, send: EamuseSend): Promise<any> => {
    const result = {
        play_id: K.ITEM('s32', 1),
        ...(await getInfoCommon(req)),
    };
    await send.object(result);
};

/**
 * Handler for new profile
 */
const newPlayer = async (req: EamuseInfo, data: any, send: EamuseSend): Promise<any> => {
    const refid = $(data).str('ref_id');
    if (!refid) return send.deny();

    const name = $(data).str('name');
    const version = getVersion(req);

    if (version == 'v29') {
        await utils.withLock(refid, async () => {
            const params = await utils.readParams(refid, version);
            params.params.m39_profile_initialized = true;
            await utils.writeParams(refid, version, params);
        });
    }

    send.object(await getProfile(refid, version, name, isOmniRequest(req)));
};

/**
 * Return the previous-version summary used by the cabinet's migration screen.
 * `result = 1` is distinct from a normal profile (`result = 0`) and a missing
 * profile (`result = 2`). The game sends player.conversion only after the user
 * accepts this preview.
 */
const getConversionPreview = async (refid: string, sourceVersion: string, omni: boolean) => {
    const profile = await utils.readProfile(refid);
    const params = await utils.readParams(refid, sourceVersion);
    // the migration screen shows how many charts have each medal (popn.dll 0x2c4a80: medal_cnt, clear_type 0-12)
    const medals: { [clearType: number]: number } = {};
    for (const score of Object.values((await utils.readScores(refid, sourceVersion, true)).scores) as any[]) {
        const clearType = CLEAR_TYPE_OF[score.clear_type] || 0;
        if (clearType > 0) medals[clearType] = (medals[clearType] || 0) + 1;
    }
    return {
        name: K.ITEM('str', profile.name),
        chara: K.ITEM('s16', Number(params.params.chara ?? -1)),
        con_type: K.ITEM('s8', 0),
        result: K.ITEM('s8', 1),
        medal_cnt: Object.keys(medals).map(Number).sort((a, b) => a - b).map(clearType => ({
            clear_type: K.ITEM('s8', clearType),
            cnt: K.ITEM('s16', Math.min(medals[clearType], 32767)),
        })),
        music: await getScores(refid, sourceVersion, false, true, omni),
    };
};

/**
 * Whether a card already played this version: saved scores or saved progress.
 * Params alone do not count, the WebUI writes them (decorations) before the first play.
 */
const hasPlayed = async (refid: string, version: string): Promise<boolean> => {
    const scores = await DB.FindOne<any>(refid, { collection: 'scores', version });
    if (scores && Object.keys(scores.scores || {}).length > 0) return true;
    return !!(await DB.FindOne<any>(refid, { collection: 'achievements', version }));
};

// Version-specific menu positions are intentionally excluded.
const V29_CONVERSION_FIELDS = [
    'tutorial', 'read_news', 'nice', 'favorite_chara', 'use_navi',
    // power_point / power_point_list (pop'n class) are not carried: High Cheers resets the pop'n class of Jam&Fizz
    // and counts it its own way (official guide, "new features: pop'n class")
    'player_point',
    'hispeed', 'popkun', 'hidden', 'hidden_rate', 'sudden', 'sudden_rate',
    'randmir', 'gauge_type',
    'full_setting', 'guide_se', 'guide_se_vol', 'lift', 'lift_rate',
];

/**
 * The obstruction options (net battle "ojama", see options.ts OJAMA_NAMES). High Cheers takes them only from
 * its own saved data: the other options carried over from Jam&Fizz apply, these do not.
 */
const OJAMA_OPTIONS = ['ojama_0', 'ojama_1', 'forever_0', 'forever_1'];

/** `options` with the obstruction options replaced by the ones of the High Cheers record (`own`), if any. */
const withOwnOjama = (options: { [name: string]: number }, own?: { [name: string]: number }) => {
    const out = { ...options };
    for (const name of OJAMA_OPTIONS) {
        if (own && own[name] !== undefined) out[name] = own[name]; else delete out[name];
    }
    return out;
};

const normalizeConvertedV29Params = (params: any, sourceParams?: any) => {
    params.mode = 0;
    params.music = -1;   // no song chosen yet in High Cheers (see EXTRA_DATA_V29)
    params.sheet = 0;
    params.category = 0;
    params.sub_category = 0;
    params.chara_category = 0;
    params.judge = 1;

    if (!Array.isArray(params.latest_music) || params.latest_music.every((id: any) => Number(id) < 0)) {
        const lastMusic = Number(sourceParams?.music ?? -1);
        params.latest_music = [
            ...(lastMusic >= 0 ? [lastMusic] : []),
            ...Array(30).fill(-1),
        ].slice(0, 30);
    }
    params.m39_conversion_revision = 2;
};

/**
 * Create the High Cheers profile after the player accepts Jam&Fizz migration.
 */
const conversion = async (req: EamuseInfo, data: any, send: EamuseSend): Promise<any> => {
    const refid = $(data).str('ref_id');
    if (!refid) return send.deny();

    const version = getVersion(req);
    const name = $(data).str('name');
    if (version != 'v29') {
        return send.object(await getProfile(refid, version, name, isOmniRequest(req)));
    }

    const sourceVersion = 'v28';
    if (!await utils.hasVersionData(refid, sourceVersion)) {
        return send.object({ result: K.ITEM('s8', 2) });
    }

    // one save at a time per card, with the WebUI pages (utils.withLock)
    await utils.withLock(refid, async () => {
    const sourceParams = await utils.readParams(refid, sourceVersion);
    const targetParams = await utils.readParams(refid, version);
    // a card that already has High Cheers progress keeps it: Jam&Fizz only fills what is missing
    const keepTarget = targetParams.params.m39_profile_initialized === true || await hasPlayed(refid, version);
    // options set on the WebUI before the first High Cheers play were chosen for High Cheers: Jam&Fizz's do not replace them
    const presetOptions = keepTarget ? {} : _.pick(targetParams.params, playOptions.OPTION_FIELDS.map((field) => field.name));
    for (const field of V29_CONVERSION_FIELDS) {
        if (sourceParams.params[field] !== undefined && (!keepTarget || targetParams.params[field] === undefined)) {
            targetParams.params[field] = _.cloneDeep(sourceParams.params[field]);
        }
    }
    const requestedChara = $(data).number('chara', Number(sourceParams.params.chara ?? 0));
    if (!keepTarget || targetParams.params.chara === undefined || targetParams.params.chara < 0) {
        targetParams.params.chara = requestedChara;
    }
    targetParams.params.favorite_chara = (targetParams.params.favorite_chara || [])
        .slice(0, 100).concat(Array(100).fill(-1)).slice(0, 100);
    targetParams.params.power_point_list = (targetParams.params.power_point_list || [])
        .slice(0, 20).concat(Array(20).fill(-1)).slice(0, 20);
    if (!keepTarget) normalizeConvertedV29Params(targetParams.params, sourceParams.params);
    Object.assign(targetParams.params, presetOptions);

    const sourceScores = await utils.readScores(refid, sourceVersion, true);
    targetParams.params.m39_converted_play_cnt = Object.values(sourceScores.scores)
        .reduce((total: number, score: any) => total + (Number(score.cnt) || 0), 0);
    targetParams.params.m39_profile_initialized = true;
    targetParams.params.m39_converted_from = sourceVersion;

    const sourceAchievements = <AchievementsUsaneko>await utils.readAchievements(
        refid, sourceVersion, createDefaultAchievements(sourceVersion)
    );
    const targetAchievements = <AchievementsUsaneko>await utils.readAchievements(
        refid, version, createDefaultAchievements(version)
    );
    if (keepTarget) {
        targetAchievements.items = { ..._.cloneDeep(sourceAchievements.items || {}), ...(targetAchievements.items || {}) };
        targetAchievements.charas = _.mergeWith({}, sourceAchievements.charas || {}, targetAchievements.charas || {},
            (a: any, b: any) => Math.max(Number(a) || 0, Number(b) || 0));
        targetAchievements.stamps = { ..._.cloneDeep(sourceAchievements.stamps || {}), ...(targetAchievements.stamps || {}) };
    } else {
        targetAchievements.items = _.cloneDeep(sourceAchievements.items || {});
        targetAchievements.charas = _.cloneDeep(sourceAchievements.charas || {});
        targetAchievements.stamps = _.cloneDeep(sourceAchievements.stamps || {});
    }

    for (const item of getNodesAsArray(data, 'item')) {
        const type = $(item).number('type');
        const id = $(item).number('id');
        targetAchievements.items[`${type}:${id}`] = $(item).number('param');
    }
    await utils.writeAchievements(refid, version, targetAchievements);
    await utils.writeParams(refid, version, targetParams);
    });

    send.object(await getProfile(refid, version, name, isOmniRequest(req)));
};

/**
 * Handler for existing profile
 */
const read = async (req: EamuseInfo, data: any, send: EamuseSend): Promise<any> => {
    const refid = $(data).str('ref_id');
    if (!refid) return send.deny();

    const version = getVersion(req);
    if (version == 'v29') {
        const targetParams = await utils.readParams(refid, version);
        if (targetParams.params.m39_profile_initialized !== true &&
            !await hasPlayed(refid, version) &&
            await utils.hasVersionData(refid, 'v28')) {
            return send.object(await getConversionPreview(refid, 'v28', isOmniRequest(req)));
        }
    }

    send.object(await getProfile(refid, version, undefined, isOmniRequest(req)));
};

/**
 * Handler fo buying goods with lumina
 */
const buy = async (req: EamuseInfo, data: any, send: EamuseSend): Promise<any> => {
    const refid = $(data).str('ref_id');
    if (!refid) return send.deny();

    const type = $(data).number('type', -1);
    const id = $(data).number('id', -1);
    const param = $(data).number('param', 0);
    const price = $(data).number('price', 0);
    const lumina = $(data).number('lumina', 0);

    if (type < 0 || id < 0) {
        return send.deny();
    }

    if (lumina >= price) {
        const version = getVersion(req);

        await utils.withLock(refid, async () => {
            const achievements = <AchievementsUsaneko>await utils.readAchievements(refid, version, createDefaultAchievements(version));
            if (!achievements.items) achievements.items = {};
            achievements.items[`${type}:${id}`] = param;
            await utils.writeAchievements(refid, version, achievements);

            const params = await utils.readParams(refid, version);
            params.params.player_point = lumina - price;
            await utils.writeParams(refid, version, params);
        });
    }
    send.success();
};

/**
 * Handler for getting the user scores
 */
const readScore = async (req: EamuseInfo, data: any, send: EamuseSend): Promise<any> => {
    const refid = $(data).str('ref_id');
    const version = getVersion(req);
    if (!refid) return send.deny();

    if (version == 'v29') {
        return send.object({ music: await getHighCheersScores(refid, isOmniRequest(req)) });
    }
    send.object({ music: await getScores(refid, version, false, false, isOmniRequest(req)) });
};

const CLEAR_TYPE_OF = {
    100: 1, 200: 2, 300: 3, 400: 4, 500: 5, 600: 6, 700: 7, 800: 8, 900: 9, 1000: 10, 1100: 11, 1200: 12,
};

/**
 * High Cheers keeps two records per chart and reads both from read_score only (popn.dll 0xb4760):
 *   score / clear_type / clear_rank / cnt   BEST: every version up to Jam&Fizz and High Cheers itself
 *   score_ver / clear_type_ver             VER BEST: High Cheers only
 * The game reads every music node into the same stack buffer without clearing it, so a node without
 * score_ver / clear_type_ver keeps whatever the buffer held: always send both (0 = not played in this version).
 * BEST follows the score sharing setting; without sharing it is High Cheers plus the converted Jam&Fizz records.
 */
const getHighCheersScores = async (refid: string, omni: boolean) => {
    const version = 'v29';
    const params = await utils.readParams(refid, version);
    const own = await utils.readScores(refid, version, true);
    let best = await utils.readScores(refid, version, false);
    if (!U.GetConfig("enable_score_sharing") && params.params.m39_converted_from == 'v28') {
        best = utils.mergeScoreDocuments(version, [await utils.readScores(refid, 'v28', true), own]);
    }
    const keys = _.uniq([...Object.keys(best.scores), ...Object.keys(own.scores)]);
    const result = [];
    for (const key of keys) {
        const [music, sheet] = key.split(':').map(k => parseInt(k, 10));
        if (isNaN(music) || isNaN(sheet) || music < 0) continue;
        if (!omni && music > GAME_MAX_MUSIC_ID[version]) continue;
        if (sheet < 0 || sheet > MAX_SHEET[version]) continue;
        // charts 4-6 are High Cheers' own: the same numbers are other charts in older versions (Tune Street keeps
        // its old-mode NORMAL / HYPER / EX there), so those come from High Cheers records only
        if (sheet > 3 && !own.scores[key]) continue;
        const b = sheet > 3 ? own.scores[key] : best.scores[key] || own.scores[key];
        const v = own.scores[key];
        const bestScore = Number(b.score) || 0;
        const node: any = {
            music_num: K.ITEM('s16', music),
            sheet_num: K.ITEM('u8', sheet),
            score: K.ITEM('s32', bestScore),
            clear_type: K.ITEM('u8', CLEAR_TYPE_OF[b.clear_type] || 0),
            clear_rank: K.ITEM('u8', b.clear_rank !== undefined && b.clear_rank !== null ? b.clear_rank : getRank(bestScore)),
            cnt: K.ITEM('s16', Math.min(Number(b.cnt) || 0, 32767)),
            score_ver: K.ITEM('s32', v ? Number(v.score) || 0 : 0),
            clear_type_ver: K.ITEM('u8', v ? CLEAR_TYPE_OF[v.clear_type] || 0 : 0),
        };
        if (v) {
            // details of the High Cheers record (the game does not read them; kept as before)
            const opts = v.options || {};
            Object.assign(node, {
                cool: K.ITEM('s16', v.cool ?? 0),
                great: K.ITEM('s16', v.great ?? 0),
                good: K.ITEM('s16', v.good ?? 0),
                bad: K.ITEM('s16', v.bad ?? 0),
                combo: K.ITEM('s16', v.combo ?? 0),
                highlight: K.ITEM('s16', v.highlight ?? 0),
                gauge: K.ITEM('s16', v.gauge ?? 0),
                gauge_type: K.ITEM('s8', v.gauge_type ?? 0),
                slow: K.ITEM('s16', v.slow ?? 0),
                fast: K.ITEM('s16', v.fast ?? 0),
                ex_gauge_lv: K.ITEM('s8', v.ex_gauge_lv ?? -1),
                hidden: K.ITEM('bool', opts.hidden ?? 0),
                hidden_rate: K.ITEM('s16', opts.hidden_rate ?? -1),
                sudden: K.ITEM('bool', opts.sudden ?? 0),
                sudden_rate: K.ITEM('s16', opts.sudden_rate ?? -1),
                hispeed: K.ITEM('s16', opts.hispeed ?? 10),
                popkun: K.ITEM('u8', opts.popkun ?? 0),
                randmir: K.ITEM('s8', opts.randmir ?? 0),
                ojama_0: K.ITEM('u8', opts.ojama_0 ?? 0),
                ojama_1: K.ITEM('u8', opts.ojama_1 ?? 0),
                forever_0: K.ITEM('bool', opts.forever_0 ?? 0),
                forever_1: K.ITEM('bool', opts.forever_1 ?? 0),
                full_setting: K.ITEM('bool', opts.full_setting ?? 1),
                guide_se: K.ITEM('s8', opts.guide_se ?? 0),
                guide_se_vol: K.ITEM('u8', opts.guide_se_vol ?? 3),
                lift: K.ITEM('bool', opts.lift ?? 0),
                lift_rate: K.ITEM('s16', opts.lift_rate ?? 0),
                judge_ad: K.ITEM('s8', opts.judge_ad ?? 0),
                roof: K.ITEM('s16', opts.roof ?? 0),
                long_pop: K.ITEM('s8', opts.long_pop ?? 1),
                judge: K.ITEM('u8', opts.judge ?? 1),
            });
        }
        result.push(node);
    }
    return result;
};

/**
 * High Cheers requests the saved play options for the selected chart before
 * entering a game. Returning CORE's empty success response resets them.
 */
const readOption = async (req: EamuseInfo, data: any, send: EamuseSend): Promise<any> => {
    const refid = $(data).str('ref_id');
    if (!refid) return send.deny();

    const version = getVersion(req);
    const music = $(data).number('music_num');
    const sheet = $(data).number('sheet_num');
    const scores = await utils.readScores(refid, version, true);
    const params = await utils.readParams(refid, version);
    const key = `${music}:${sheet}`;
    let options: { [name: string]: number } = {};
    // Jam&Fizz per chart options of a converted card keep applying (the game does the same)
    if (version == 'v29' && params.params.m39_converted_from == 'v28') {
        const sourceScores = await utils.readScores(refid, 'v28', true);
        Object.assign(options, sourceScores.scores[key]?.options || {});
    }
    Object.assign(options, scores.scores[key]?.options || {});
    if (version == 'v29') options = withOwnOjama(options, scores.scores[key]?.options);
    // per chart, then the profile, then the server defaults (WebUI "option defaults"), then the built-in value
    const defaults = version == 'v29' ? await playOptions.readDefaults() : {};
    const value = (name: string, fallback: number) =>
        options[name] ?? params.params[name] ?? defaults[name] ?? fallback;

    const option = {
        hispeed: K.ITEM('s16', value('hispeed', 10)),
        popkun: K.ITEM('u8', value('popkun', 0)),
        hidden: K.ITEM('bool', value('hidden', 0)),
        hidden_rate: K.ITEM('s16', value('hidden_rate', -1)),
        sudden: K.ITEM('bool', value('sudden', 0)),
        sudden_rate: K.ITEM('s16', value('sudden_rate', -1)),
        randmir: K.ITEM('s8', value('randmir', 0)),
        gauge_type: K.ITEM('s8', value('gauge_type', 0)),
        ojama_0: K.ITEM('u8', value('ojama_0', 0)),
        ojama_1: K.ITEM('u8', value('ojama_1', 0)),
        forever_0: K.ITEM('bool', value('forever_0', 0)),
        forever_1: K.ITEM('bool', value('forever_1', 0)),
        full_setting: K.ITEM('bool', value('full_setting', 1)),
        guide_se: K.ITEM('s8', value('guide_se', 0)),
        guide_se_vol: K.ITEM('u8', value('guide_se_vol', 3)),
        lift: K.ITEM('bool', value('lift', 0)),
        lift_rate: K.ITEM('s16', value('lift_rate', 0)),
        judge_ad: K.ITEM('s8', value('judge_ad', 0)),
        roof: K.ITEM('s16', value('roof', 0)),
        long_pop: K.ITEM('s8', value('long_pop', 1)),
        judge: K.ITEM('u8', value('judge', version == 'v29' ? 1 : 0)),
    };

    // Jam&Fizz and High Cheers read these fields from the <option> child (High Cheers: popn.dll 0xa66c0).
    // High Cheers also gets them flat as before; the game ignores those.
    if (version == 'v29') {
        playOptions.noteGiven(refid, key, _.mapValues(option, (item: any) => Number(_.get(item, '@content[0]', _.get(item, '@content')))));
        return send.object({ option, ...option });
    }
    return send.object(version == 'v28' ? { option } : option);
};

/**
 * Read the user scores and format them (profile/friend)
 * @param refid ID of the user
 * @param forFriend If true, format the output for friend request.
 * @param ownVersionOnly Do not merge records from prior game versions.
 */
const getScores = async (
    refid: string,
    version: string,
    forFriend: boolean = false,
    ownVersionOnly: boolean = false,
    omni: boolean = false,
    conversionSource?: string,
) => {
    let scoresData = await utils.readScores(refid, version, ownVersionOnly);
    if (conversionSource && !ownVersionOnly && !U.GetConfig("enable_score_sharing")) {
        const sourceScores = await utils.readScores(refid, conversionSource, true);
        scoresData = utils.mergeScoreDocuments(version, [sourceScores, scoresData]);
    }
    // the merged records may carry options of an older version: High Cheers keeps only its own obstructions
    const ownScores = version == 'v29' && !ownVersionOnly ? await utils.readScores(refid, version, true) : undefined;
    const result = [];

    for (const key in scoresData.scores) {
        const keyData = key.split(':');
        const score = scoresData.scores[key];
        const music = parseInt(keyData[0], 10);
        const sheet = parseInt(keyData[1], 10);
        const clearType = {
            100: 1,
            200: 2,
            300: 3,
            400: 4,
            500: 5,
            600: 6,
            700: 7,
            800: 8,
            900: 9,
            1000: 10,
            1100: 11,
            // LONG POP off clear: High Cheers only; the versions before it show it as their EASY clear
            1200: version == 'v29' ? 12 : 4,
        }[score.clear_type] || 0;

        if (!omni && (music > GAME_MAX_MUSIC_ID[version])) {
            continue;
        }
        if (isNaN(sheet) || sheet < 0 || sheet > MAX_SHEET[version]) {
            continue;
        }
        // charts 4-6: High Cheers' own records only (see getHighCheersScores)
        if (sheet > 3 && version == 'v29' && !(ownScores || (ownVersionOnly ? scoresData : undefined))?.scores[key]) {
            continue;
        }

        if (forFriend) {
            result.push(K.ATTR({
                music_num: music.toString(),
                sheet_num: sheet.toString(),
                score: score.score.toString(),
                cleartype: clearType.toString(),
                clearrank: (score.clear_rank !== undefined ? score.clear_rank : getRank(score.score)).toString()
            }));
        } else {
            const musicData: any = {
                music_num: K.ITEM('s16', music),
                sheet_num: K.ITEM('u8', sheet),
                score: K.ITEM('s32', score.score),
                clear_type: K.ITEM('u8', clearType),
                clear_rank: K.ITEM('u8', score.clear_rank !== undefined ? score.clear_rank : getRank(score.score)),
                cnt: K.ITEM('s16', score.cnt),
            };
            if (version == 'v29') {
                const opts = version == 'v29'
                    ? withOwnOjama(score.options || {}, (ownScores || scoresData).scores[key]?.options)
                    : score.options || {};
                Object.assign(musicData, {
                    cool: K.ITEM('s16', score.cool ?? 0),
                    great: K.ITEM('s16', score.great ?? 0),
                    good: K.ITEM('s16', score.good ?? 0),
                    bad: K.ITEM('s16', score.bad ?? 0),
                    combo: K.ITEM('s16', score.combo ?? 0),
                    highlight: K.ITEM('s16', score.highlight ?? 0),
                    gauge: K.ITEM('s16', score.gauge ?? 0),
                    gauge_type: K.ITEM('s8', score.gauge_type ?? 0),
                    slow: K.ITEM('s16', score.slow ?? 0),
                    fast: K.ITEM('s16', score.fast ?? 0),
                    ex_gauge_lv: K.ITEM('s8', score.ex_gauge_lv ?? -1),
                    hidden: K.ITEM('bool', opts.hidden ?? 0),
                    hidden_rate: K.ITEM('s16', opts.hidden_rate ?? -1),
                    sudden: K.ITEM('bool', opts.sudden ?? 0),
                    sudden_rate: K.ITEM('s16', opts.sudden_rate ?? -1),
                    hispeed: K.ITEM('s16', opts.hispeed ?? 10),
                    popkun: K.ITEM('u8', opts.popkun ?? 0),
                    randmir: K.ITEM('s8', opts.randmir ?? 0),
                    ojama_0: K.ITEM('u8', opts.ojama_0 ?? 0),
                    ojama_1: K.ITEM('u8', opts.ojama_1 ?? 0),
                    forever_0: K.ITEM('bool', opts.forever_0 ?? 0),
                    forever_1: K.ITEM('bool', opts.forever_1 ?? 0),
                    full_setting: K.ITEM('bool', opts.full_setting ?? 1),
                    guide_se: K.ITEM('s8', opts.guide_se ?? 0),
                    guide_se_vol: K.ITEM('u8', opts.guide_se_vol ?? 3),
                    lift: K.ITEM('bool', opts.lift ?? 0),
                    lift_rate: K.ITEM('s16', opts.lift_rate ?? 0),
                    judge_ad: K.ITEM('s8', opts.judge_ad ?? 0),
                    roof: K.ITEM('s16', opts.roof ?? 0),
                    long_pop: K.ITEM('s8', opts.long_pop ?? 1),
                    judge: K.ITEM('u8', opts.judge ?? 1),
                });
            }
            result.push(musicData);
        }
    }

    return result;
};

/**
 * Return the rank based on the given score
 */
const getRank = (score: number): number => {
    if (score < 50000) {
        return 1
    } else if (score < 62000) {
        return 2
    } else if (score < 72000) {
        return 3
    } else if (score < 77000) {
        return 4
    } else if (score < 82000) {
        return 5
    } else if (score < 86000) {
        return 6
    } else if (score < 90000) {
        return 7
    } else if (score < 93000) {
        return 8
    } else if (score < 95000) {
        return 9
    } else if (score < 98000) {
        return 10
    } else if (score < 99000) {
        return 11
    }
    return 12
}

/**
 * Handler for saving the scores
 */
const writeScore = async (req: EamuseInfo, data: any, send: EamuseSend): Promise<any> => {
    const version = getVersion(req);
    const refid = $(data).str('ref_id');
    if (!refid) return send.deny();

    const music = $(data).number('music_num', -1);
    if (music < 0) return send.success();
    const sheet = $(data).number('sheet_num');
    const clear_type = {
        1: 100,
        2: 200,
        3: 300,
        4: 400,
        5: 500,
        6: 600,
        7: 700,
        8: 800,
        9: 900,
        10: 1000,
        11: 1100,
        12: 1200,
    }[$(data).number('clear_type')];
    const score = $(data).number('score');
    const isOptionSave = $(data).bool('is_option_save');
    // PLAY SHARE was pressed on this result (High Cheers; see handler/playshare.ts)
    const isImageStore = $(data).bool('is_image_store');
    const options = {
        hispeed: $(data).number('hispeed'),
        popkun: $(data).number('popkun'),
        hidden: $(data).bool('hidden') ? 1 : 0,
        hidden_rate: $(data).number('hidden_rate'),
        sudden: $(data).bool('sudden') ? 1 : 0,
        sudden_rate: $(data).number('sudden_rate'),
        randmir: $(data).number('randmir'),
        gauge_type: $(data).number('gauge_type'),
        ojama_0: $(data).number('ojama_0'),
        ojama_1: $(data).number('ojama_1'),
        forever_0: $(data).bool('forever_0') ? 1 : 0,
        forever_1: $(data).bool('forever_1') ? 1 : 0,
        full_setting: $(data).bool('full_setting') ? 1 : 0,
        guide_se: $(data).number('guide_se'),
        guide_se_vol: $(data).number('guide_se_vol'),
        lift: $(data).bool('lift') ? 1 : 0,
        lift_rate: $(data).number('lift_rate'),
        judge_ad: $(data).number('judge_ad'),
        roof: $(data).number('roof'),
        long_pop: $(data).number('long_pop'),
        judge: $(data).number('judge'),
    };
    const detail = {
        clear_rank: $(data).number('clear_rank'),
        cool: $(data).number('cool'),
        great: $(data).number('great'),
        good: $(data).number('good'),
        bad: $(data).number('bad'),
        combo: $(data).number('combo'),
        highlight: $(data).number('highlight'),
        gauge: $(data).number('gauge'),
        gauge_type: $(data).number('gauge_type'),
        slow: $(data).number('slow'),
        fast: $(data).number('fast'),
        ex_gauge_lv: $(data).number('ex_gauge_lv'),
        is_super_extra: $(data).number('is_super_extra'),
        play_id: $(data).number('play_id'),
        stage: $(data).number('stage'),
        mode: $(data).number('mode'),
        chara_num: $(data).number('chara_num'),
        play_date: $(data).number('play_date'),
        category: $(data).number('category'),
        sub_category: $(data).number('sub_category'),
        select_total_time: $(data).number('select_total_time'),
        select_used_time: $(data).number('select_used_time'),
        select_remain_time: $(data).number('select_remain_time'),
        my_graph: $(data).numbers('my_graph'),
    };

    const key = `${music}:${sheet}`;
    // one save at a time per card, with the WebUI option pages (utils.withLock)
    await utils.withLock(refid, async () => {
    // Score details and saved chart options are independent. A chart option changed on the WebUI after the game
    // read it is kept over the game's unchanged copy (options.ts withWebEdits).
    const savedOptions = isOptionSave ? { options: version == 'v29' ? playOptions.withWebEdits(refid, key, options) : options } : {};

    const scoresData = await utils.readScores(refid, version, true);
    const previousBest = Number(scoresData.scores[key]?.score || 0);
    if (!scoresData.scores[key]) {
        scoresData.scores[key] = {
            score,
            cnt: 1,
            clear_type: clear_type || 0,
            ...detail,
            ...savedOptions,
        };
    } else {
        const isNewBest = score >= scoresData.scores[key].score;
        scoresData.scores[key] = {
            ...scoresData.scores[key],
            score: Math.max(score, scoresData.scores[key].score),
            cnt: scoresData.scores[key].cnt + 1,
            clear_type: utils.betterClear(clear_type || 0, scoresData.scores[key].clear_type || 0),
            ...(isNewBest ? detail : {}),
            ...savedOptions,
        };
    }

    await utils.writeScores(refid, version, scoresData);
    await stats.recordMusic(refid, version, [music]);

    if (version == 'v29') {
        await playShare.recordResult(refid, music, sheet, clear_type, score, previousBest, options, detail, isImageStore);
    }

    if (version == 'v29' && getNodesAsArray(data, 'ex_info').some(e => _.isPlainObject(e))) {
        const achievements = <AchievementsUsaneko>await utils.readAchievements(refid, version, createDefaultAchievements(version));
        if (saveExInfo(achievements, data)) await utils.writeAchievements(refid, version, achievements);
    }

    // play_date is a cabinet UTC timestamp in seconds.
    if (version == 'v29') {
        const params = await utils.readParams(refid, version);
        const playDate = detail.play_date;
        if (Number.isFinite(playDate) && playDate > Number(params.params.m39_last_played_at || 0)) {
            params.params.m39_last_played_at = playDate;
        }
        if (isOptionSave) Object.assign(params.params, playOptions.withWebEdits(refid, 'profile', options));
        await utils.writeParams(refid, version, params);
    }
    });

    send.success();
};

/**
 * Get/create the profile based on refid
 * @param refid the profile refid
 * @param name if defined, create/update the profile with the given name
 */
const getProfile = async (refid: string, version: string, name?: string, omni: boolean = false) => {
    const profile = await utils.readProfile(refid);
    const rivals = await utils.readRivals(refid);
    const params = await utils.readParams(refid, version);
    const modern = isModern(version);
    const play = stats.view(await stats.readStats(refid, version), 10);

    if (name && name.length > 0) {
        profile.name = name;
        await utils.writeProfile(refid, profile);
    }

    // 20 songs from usaneko on (bemaniutils); Jam&Fizz / High Cheers keep the 10 they were tested with
    const myBestLength = modern ? 10 : 20;
    let myBest = Array(myBestLength).fill(-1);
    const scores = await utils.readScores(refid, version, true);
    const conversionSource = version == 'v29' && params.params.m39_converted_from == 'v28'
        ? 'v28' : undefined;
    // BEST is shared; VER BEST remains v29-only.
    let popularityScores = version == 'v29'
        ? await utils.readScores(refid, version, false)
        : scores;
    if (conversionSource && !U.GetConfig("enable_score_sharing")) {
        const sourceScores = await utils.readScores(refid, conversionSource, true);
        popularityScores = utils.mergeScoreDocuments(version, [sourceScores, scores]);
    }

    // Normalize converted profiles until they contain a real v29 chart result.
    if (version == 'v29' &&
        params.params.m39_converted_from == 'v28' &&
        Number(params.params.m39_conversion_revision || 0) < 2) {
        if (Object.keys(scores.scores).length == 0) {
            const sourceParams = await utils.readParams(refid, 'v28');
            normalizeConvertedV29Params(params.params, sourceParams.params);
        } else {
            params.params.m39_conversion_revision = 2;
        }
        await utils.writeParams(refid, version, params);
    }

    const totalPlayCount = Object.values(scores.scores).reduce((total: number, score: any) => total + (Number(score.cnt) || 0), 0)
        + (version == 'v29' ? Number(params.params.m39_converted_play_cnt || 0) : 0);
    const todayPlayCount = version == 'v29' ? Number(params.params.m39_today_play_cnt || 0) : 0;
    const totalDays = version == 'v29' ? Number(params.params.m39_total_days || 0) : 0;
    const consecutiveDays = version == 'v29' ? Number(params.params.m39_consecutive_days || 0) : 0;
    if (Object.entries(popularityScores.scores).length > 0) {
        const playCount = new Map();
        for (const key in popularityScores.scores) {
            const keyData = key.split(':');
            const music = parseInt(keyData[0], 10);
            playCount.set(music, (playCount.get(music) || 0) + popularityScores.scores[key].cnt);
        }

        const sortedPlayCount = new Map([...playCount.entries()].sort((a, b) => b[1] - a[1]));
        let i = 0;
        for (const value of sortedPlayCount.keys()) {
            if (i >= myBestLength) {
                break;
            }
            myBest[i] = value;
            i++;
        }
    }

    let player: any = {
        result: K.ITEM('s8', 0),
        account: {
            name: K.ITEM('str', profile.name),
            g_pm_id: K.ITEM('str', profile.friendId),
            staff: K.ITEM('s8', 0),
            item_type: K.ITEM('s16', params.params.profile_item_type || 0),
            item_id: K.ITEM('s16', params.params.profile_item_id || 0),
            is_conv: K.ITEM('s8', 0),
            license_data: K.ARRAY('s16', Array(20).fill(-1)),
            my_best: K.ARRAY('s16', myBest),
            active_fr_num: K.ITEM('u8', rivals.rivals.length),

            // Jam&Fizz / High Cheers: the counters those versions were tested with (see write()).
            // usaneko..UniLab: the server's own play statistics (stats.ts).
            total_play_cnt: K.ITEM('s16', Math.min(modern ? totalPlayCount : play.total, 32767)),
            today_play_cnt: K.ITEM('s16', modern ? todayPlayCount : play.today),
            consecutive_days: K.ITEM('s16', modern ? consecutiveDays : play.consecutive),
            total_days: K.ITEM('s16', modern ? totalDays : play.totalDays),
            interval_day: K.ITEM('s16', modern ? Number(params.params.m39_interval_day ?? -1) : play.interval),
            latest_music: K.ARRAY('s16', modern ? [-1, -1, -1, -1, -1] : play.latest),
        },
        netvs: {
            record: K.ARRAY('s16', [0, 0, 0, 0, 0, 0]),
            dialog: [
                K.ITEM('str', 'dialog'),
                K.ITEM('str', 'dialog'),
                K.ITEM('str', 'dialog'),
                K.ITEM('str', 'dialog'),
                K.ITEM('str', 'dialog'),
                K.ITEM('str', 'dialog'),
            ],
            ojama_condition: K.ARRAY('s8', Array(74).fill(0)),
            set_ojama: K.ARRAY('s8', [0, 0, 0]),
            set_recommend: K.ARRAY('s8', [0, 0, 0]),
            netvs_play_cnt: K.ITEM('u32', 0),
        },
        eaappli: {
            // 1 shows the PLAY SHARE button of the High Cheers result screen
            relation: K.ITEM('s8', playShare.relation(version)),
        },
        custom_cate: {
            valid: K.ITEM('s8', 0),
            lv_min: K.ITEM('s8', -1),
            lv_max: K.ITEM('s8', -1),
            medal_min: K.ITEM('s8', -1),
            medal_max: K.ITEM('s8', -1),
            friend_no: K.ITEM('s8', -1),
            score_flg: K.ITEM('s8', -1),
        },
        // usaneko..UniLab: replaced below by the saved NAVI-kun data
        navi_data: {
            raisePoint: K.ARRAY('s32', [-1, -1, -1, -1, -1]),
            navi_param: {
                navi_id: K.ITEM('u16', 0),
                friendship: K.ITEM('s32', 0),
            },
        },
        music: await getScores(refid, version, false, false, omni, conversionSource),
        mission: [],
        area: [],
        course_data: [],
        fes: [],
        item: [],
        chara_param: [],
        stamp: [],
    };

    // Add version specific datas
    const extraData = getExtraData(version);
    if (version == 'v29') {
        // options the card never saved get the server defaults set in the WebUI
        const defaults = await playOptions.readDefaults();
        for (const name of Object.keys(defaults)) {
            if (extraData[name] && extraData[name].path == 'option') extraData[name].default = defaults[name];
        }
    }
    utils.addExtraData(player, params, extraData);
    if (version == 'v29') {
        // a new credit: what the game now holds (WebUI changes from here on are put back over its copy, see options.ts)
        playOptions.noteGiven(refid, 'profile', _.mapValues(_.omitBy(extraData, (meta) => meta.isArray),
            (meta, name) => _.get(params, `params.${name}`, meta.default)));
        // option_tuto: the game shows the option screen tutorial once (popn.dll 0xa5870) and never saves the flag
        const tutorial = String(U.GetConfig('option_tutorial') || 'first');
        const show = tutorial == 'always' || (tutorial == 'first' && !await hasPlayed(refid, version));
        player.account.option_tuto = K.ITEM('bool', show ? 1 : 0);
    }
    if (!modern && _.get(params, 'params.tutorial') === undefined) {
        player.account.tutorial = K.ITEM('s16', play.total > 1 ? 100 : 0);
    }

    if (version == 'v28' && params.params.tutorial !== undefined) {
        player.account.tutorial = K.ITEM('s16', normalizeV28Tutorial(Number(params.params.tutorial)));
    }

    if (version == 'v29') {
        player.event_p29 = {};
    }

    const achievements = <AchievementsUsaneko>await utils.readAchievements(refid, version, createDefaultAchievements(version));

    // High Cheers: the net VS record the game saved (fixed values before)
    if (version == 'v29' && params.params.m39_netvs) {
        const saved = params.params.m39_netvs;
        player.netvs.record = K.ARRAY('s16', fixedArray(saved.record, 6, 0));
        player.netvs.ojama_condition = K.ARRAY('s8', fixedArray(saved.ojama_condition, 74, 0));
        player.netvs.set_ojama = K.ARRAY('s8', fixedArray(saved.set_ojama, 3, 0));
        player.netvs.set_recommend = K.ARRAY('s8', fixedArray(saved.set_recommend, 3, 1));
        player.netvs.netvs_play_cnt = K.ITEM('u32', Number(saved.netvs_play_cnt) || 0);
    }

    // NAVI-kun: raise points and friendship per navi, as saved by write(). High Cheers reads navi_data too
    // (popn.dll table 0x7d4798); it gets the saved values once the game saved some, the fixed ones before.
    const savedNavi = _.isArray(_.get(params, 'params.navi_points')) || Object.keys(achievements.navi || {}).length > 0;
    if (!modern || (version == 'v29' && savedNavi)) {
        player.navi_data = {
            raisePoint: K.ARRAY('s32', _.get(params, 'params.navi_points', [-1, -1, -1, -1, -1])),
            navi_param: Object.keys(achievements.navi || {}).map(id => ({
                navi_id: K.ITEM('u16', parseInt(id, 10)),
                friendship: K.ITEM('s32', achievements.navi[id]),
            })),
        };
    }

    const profileCharas = achievements.charas || {};
    for (const chara_id in profileCharas) {
        player.chara_param.push({
            chara_id: K.ITEM('u16', parseInt(chara_id, 10)),
            friendship: K.ITEM('u16', profileCharas[chara_id]),
        });
    }

    if (modern) {
        let profileStamps = achievements.stamps || {};
        if (Object.entries(profileStamps).length == 0) {
            profileStamps = { "0": 0 };
        }
        for (const stamp_id in profileStamps) {
            player.stamp.push({
                stamp_id: K.ITEM('s16', parseInt(stamp_id, 10)),
                cnt: K.ITEM('s16', profileStamps[stamp_id]),
            });
        }
    } else {
        // stamp card: one node, the last one the game saved
        let lastStamp = (achievements as any).stamp_last;
        if (!lastStamp) {
            const ids = Object.keys(achievements.stamps || {}).map(k => parseInt(k, 10)).filter(k => k > 0);
            lastStamp = ids.length ? { id: Math.max(...ids), cnt: achievements.stamps[Math.max(...ids)] } : { id: 0, cnt: 0 };
        }
        player.stamp.push({
            stamp_id: K.ITEM('s16', lastStamp.id || 0),
            cnt: K.ITEM('s16', lastStamp.cnt || 0),
        });
    }

    const profileAreas = achievements.areas || {};
    for (const area_id in profileAreas) {
        const area = profileAreas[area_id];
        player.area.push({
            area_id: K.ITEM('u32', parseInt(area_id, 10)),
            chapter_index: K.ITEM('u8', area.chapter_index),
            gauge_point: K.ITEM('u16', area.gauge_point),
            is_cleared: K.ITEM('bool', area.is_cleared),
            diary: K.ITEM('u32', area.diary),
        });
    }

    const profileCourses = achievements.courses || {};
    for (const course_id in profileCourses) {
        const course = profileCourses[course_id];
        // older saves were keyed by course only: skipped once the same course and difficulty was saved again
        if (course_id.indexOf(':') < 0 && profileCourses[`${course_id}:${course.sheet_num}`]) continue;
        player.course_data.push({
            course_id: K.ITEM('s16', parseInt(course_id, 10)),
            clear_type: K.ITEM('u8', course.clear_type),
            clear_rank: K.ITEM('u8', course.clear_rank),
            total_score: K.ITEM('s32', course.total_score),
            update_count: K.ITEM('s32', course.update_count),
            sheet_num: K.ITEM('u8', course.sheet_num),
        });
    }
    // results the game reported with update_ranking that it did not keep itself
    // (High Cheers sends update_ranking for its weekly ranking, which this server does not run: not shown as courses)
    const seenCourses = new Set(Object.keys(profileCourses).map(k => `${parseInt(k, 10)}:${profileCourses[k].sheet_num}`));
    const ranked = version == 'v29' ? {} : await courseRank.savedCourses(refid, version);
    for (const key in ranked) {
        const [cid, sheet] = key.split(':').map(Number);
        if (isNaN(sheet) || seenCourses.has(`${cid}:${sheet}`)) continue;
        const c = ranked[key];
        player.course_data.push({
            course_id: K.ITEM('s16', cid),
            clear_type: K.ITEM('u8', c.clear_type || 0),
            clear_rank: K.ITEM('u8', c.clear_rank || 0),
            total_score: K.ITEM('s32', c.total_score || 0),
            update_count: K.ITEM('s32', Math.max(1, c.play_cnt || 0)),
            sheet_num: K.ITEM('u8', sheet),
        });
    }

    const profileFes = achievements.fes || {};
    for (const fes_id in profileFes) {
        const fesElt = profileFes[fes_id];
        player.fes.push({
            fes_id: K.ITEM('u32', parseInt(fes_id, 10)),
            chapter_index: K.ITEM('u8', fesElt.chapter_index),
            gauge_point: K.ITEM('u16', fesElt.gauge_point),
            is_cleared: K.ITEM('bool', fesElt.is_cleared),
        });
    }

    const profileItems = achievements.items || {};
    for (const key in profileItems) {
        const keyData = key.split(':');
        const type = parseInt(keyData[0], 10);
        const id = parseInt(keyData[1], 10);
        // already sent as forced unlocks (songs above the list, e.g. omnimix, are not forced: kept)
        if (!modern && type == 0 && id <= GAME_MAX_MUSIC_ID[version] && U.GetConfig("enable_force_unlock")) continue;

        player.item.push({
            type: K.ITEM('u8', type),
            id: K.ITEM('u16', id),
            param: K.ITEM('u16', profileItems[key]),
            is_new: K.ITEM('bool', 0),
            get_time: K.ITEM('u64', BigInt(0)),
        });
    }

    if(U.GetConfig("enable_force_unlock")) {
        for(let i = 1; i <= GAME_MAX_MUSIC_ID[version]; i++) {
            player.item.push({
                type: K.ITEM('u8', 0),
                id: K.ITEM('u16', i),
                param: K.ITEM('u16', 15),
                is_new: K.ITEM('bool', 0),
                get_time: K.ITEM('u64', BigInt(0)),
            });
        }
    }

    if (!modern) {
    // Daily missions: three a day (ids 1-228), their progress kept for that day
    const day = new Date();
    const dayKey = `${day.getFullYear()}-${day.getMonth() + 1}-${day.getDate()}`;
    let daily = (achievements as any).daily_missions;
    if (!daily || daily.date != dayKey) daily = { date: dayKey, list: {} };
    while (Object.keys(daily.list).length < 3) {
        const id = Math.floor(Math.random() * 228) + 1;
        if (!daily.list[id]) daily.list[id] = { points: 0, complete: 0 };
    }
    (achievements as any).daily_missions = daily;
    await utils.writeAchievements(refid, version, achievements);
    for (const id of Object.keys(daily.list).slice(0, 3)) {
        player.mission.push({
            mission_id: K.ITEM('u32', parseInt(id, 10)),
            gauge_point: K.ITEM('u32', daily.list[id].points || 0),
            mission_comp: K.ITEM('u32', daily.list[id].complete || 0),
        });
    }
    }

    // Kaimei events (UniLab has them too)
    if (version == 'v26' || version == 'v27') {
        // Kaimei! MN tanteisha
        player.riddles_data = {
            sp_riddles: [],
            sh_riddles: []
        }
        player.riddles_data.sp_riddles = [];

        const riddles = achievements.riddles || {};

        let i = 0;
        while (riddles[i] != undefined) {
            const riddle = riddles[i];
            player.riddles_data.sp_riddles.push({
                kaimei_gauge: K.ITEM('u16', riddle.kaimei_gauge || 0),
                is_cleared: K.ITEM('bool', riddle.is_cleared || false),
                riddles_cleared: K.ITEM('bool', riddle.riddles_cleared || false),
                select_count: K.ITEM('u8', riddle.select_count || 0),
                other_count: K.ITEM('u32', riddle.other_count || 0),
            });
            i++;
        };

        // riddle id : 1 to 20
        let randomRiddles = [];
        for (let i = 0; i < 3; i++) {
            let riddle = 0;
            do {
                riddle = Math.floor(Math.random() * 20) + 1;
            } while (randomRiddles.indexOf(riddle) >= 0);
            randomRiddles.push(riddle);

            player.riddles_data.sh_riddles.push({ sh_riddles_id: K.ITEM('u32', riddle) });
        }
    }

    // Unilab
    if (version == 'v27') {
        const teams = achievements.team || [];
        const batteries = achievements.battery || [];

        player.event_p27.first_play = K.ITEM('bool', teams.length == 0);
        player.event_p27.elem_first_play = K.ITEM('bool', batteries.length == 0);
        // The game adds 10 energy to the battery on the first play of the day.
        player.event_p27.today_first_play = K.ITEM(
            'bool', String(params.params.battery_daily_bonus_date || '') !== getGameDay()
        );

        player.event_p27.team = [];        
        for (const team of teams) {
            player.event_p27.team.push({
                team_id: K.ITEM('s16', team.team_id || 0),
                ex_no: K.ITEM('s16', team.ex_no || 0),
                point: K.ITEM('u32', team.point || 0),
                is_cleared: K.ITEM('bool', team.is_cleared || false),
            });
        };

        player.event_p27.battery = [];
        for (const battery of batteries) {
            player.event_p27.battery.push({
                battery_id: K.ITEM('s16', battery.battery_id || 0),
                energy: K.ITEM('u32', battery.energy || 0),
                is_cleared: K.ITEM('bool', battery.is_cleared || false),
            });
        };
    }

    // Jam&Fizz
    if (version == 'v28') {
        const orders = achievements.order || [];
        const lamps = achievements.neon_lamp || [];
        const stamps = achievements.neko_stamp || [];

        const gameDay = getGameDay();
        let migratedDailyBonus = false;

        // Profiles with existing progress and no date marker have already
        // received the bonus, so treat it as claimed for the current day.
        if (!params.params.burger_daily_bonus_date && orders.length > 0) {
            params.params.burger_daily_bonus_date = gameDay;
            migratedDailyBonus = true;
        }
        if (!params.params.neko_daily_bonus_date && (orders.length > 0 || stamps.length > 0)) {
            params.params.neko_daily_bonus_date = gameDay;
            migratedDailyBonus = true;
        }

        player.event_p28.burger_daily_bonus = K.ITEM(
            'bool', String(params.params.burger_daily_bonus_date || '') !== gameDay
        );
        player.event_p28.neko_daily_bonus = K.ITEM(
            'bool', String(params.params.neko_daily_bonus_date || '') !== gameDay
        );

        player.event_p28.burger_first_play = K.ITEM('bool', orders.length == 0);

        player.event_p28.order = [];
        for (const order of orders) {
            player.event_p28.order.push({
                id: K.ITEM('s16', order.id || 0),
                point: K.ITEM('u32', order.point || 0),
                patties: K.ARRAY('s16', order.patties || Array(40).fill(-1)),
                is_cleared: K.ITEM('bool', order.is_cleared || false),
            });
        };

        player.event_p28.neon_lamp = [];
        for (const lamp of lamps) {
            player.event_p28.neon_lamp.push({
                id: K.ITEM('s16', lamp.id || 0),
                point: K.ITEM('u32', lamp.point || 0),
                is_cleared: K.ITEM('bool', lamp.is_cleared || false),
            });
        };

        player.event_p28.neko_stamp = [];
        for (const stamp of stamps) {
            player.event_p28.neko_stamp.push({
                id: K.ITEM('s16', stamp.id || 0),
                point: K.ITEM('u32', stamp.point || 0),
                is_cleared: K.ITEM('bool', stamp.is_cleared || false),
            });
        };

        if (migratedDailyBonus) {
            await utils.writeParams(refid, version, params);
        }
    }

    // High Cheers: per song EX gauge and clear level (popn.dll table 0x7d4570), read at login
    if (version == 'v29') {
        const exInfo = achievements.ex_info || {};
        player.ex_info = Object.keys(exInfo).map(Number).sort((a, b) => a - b).map(music => ({
            music_num: K.ITEM('s16', music),
            point: K.ITEM('u8', exInfo[music].point || 0),
            ex_gauge_lv: K.ARRAY('u8', fixedArray(exInfo[music].ex_gauge_lv, 4, 4)),
            clear_lv: K.ARRAY('u8', fixedArray(exInfo[music].clear_lv, 4, 0)),
        }));
    }

    // High Cheers: Pop'n Basket event.
    if (version == 'v29') {
        const baskets = achievements.baskets || [];
        player.event_p29.basket_id = K.ITEM('s16', achievements.basket_id || 0);
        player.event_p29.basket = [];
        for (const basket of baskets) {
            player.event_p29.basket.push({
                id: K.ITEM('s16', basket.id || 0),
                point: K.ITEM('u32', basket.point || 0),
                is_cleared: K.ITEM('bool', basket.is_cleared || false),
            });
        }
        // serial code state (popn.dll table 0x7d3d20), only once the game saved one
        if (achievements.ensta && achievements.ensta.length) {
            player.event_p29.ensta = achievements.ensta.map(e => ({
                serial_code: K.ITEM('str', String(e.serial_code || '').slice(0, 63)),
                checked: K.ITEM('bool', e.checked ? 1 : 0),
            }));
        }
    }

    return player;
}

/**
 * Handler for saving the profile
 */
const write = async (req: EamuseInfo, data: any, send: EamuseSend): Promise<any> => {
    const refid = $(data).str('ref_id');
    if (!refid) return send.deny();

    const version = getVersion(req);
    // one save at a time per card, with the WebUI option pages (utils.withLock)
    await utils.withLock(refid, async () => {

    const params = await utils.readParams(refid, version);
    const achievements = <AchievementsUsaneko>await utils.readAchievements(refid, version, createDefaultAchievements(version));

    utils.getExtraData(data, params, getExtraData(version, true));
    if (version == 'v29') {
        // an option or customize value changed on the WebUI during this credit beats the game's unchanged copy (options.ts)
        Object.assign(params.params, playOptions.withWebEdits(refid, 'profile', params.params));
    }

    if (version == 'v28' && params.params.tutorial !== undefined) {
        params.params.tutorial = normalizeV28Tutorial(Number(params.params.tutorial));
    }

    if (version == 'v29') {
        const day = getGameDay();
        const previousDay = String(params.params.m39_last_play_day || '');
        const stageCount = getNodesAsArray(data, 'stage').length;
        const modeField: Record<number, string> = {
            1: 'm39_mode_normal',
            2: 'm39_mode_extra',
            3: 'm39_mode_time10',
            4: 'm39_mode_time16',
        };
        const startType = $(data.account || {}).number('start_type', -1);
        if (modeField[startType]) {
            const field = modeField[startType];
            params.params[field] = Number(params.params[field] || 0) + 1;
        }
        if (previousDay === day) {
            params.params.m39_today_play_cnt = Number(params.params.m39_today_play_cnt || 0) + stageCount;
        } else {
            const previous = previousDay ? new Date(`${previousDay}T00:00:00Z`).getTime() : 0;
            const current = new Date(`${day}T00:00:00Z`).getTime();
            params.params.m39_today_play_cnt = stageCount;
            params.params.m39_total_days = Number(params.params.m39_total_days || 0) + 1;
            params.params.m39_consecutive_days = previous && current - previous === 86400000
                ? Number(params.params.m39_consecutive_days || 0) + 1 : 1;
            params.params.m39_interval_day = previous ? Math.max(0, Math.round((current - previous) / 86400000) - 1) : -1;
            params.params.m39_last_play_day = day;
        }
    }

    // areas
    if (!achievements.areas) {
        achievements.areas = {};
    }

    for (const area of getNodesAsArray(data, 'area')) {
        const id = $(area).number('area_id');
        const chapter_index = $(area).number('chapter_index');
        const gauge_point = $(area).number('gauge_point');
        const is_cleared = $(area).bool('is_cleared');
        const diary = $(area).number('diary');

        achievements.areas[id] = {
            chapter_index,
            gauge_point,
            is_cleared,
            diary,
        };
    }

    // courses
    if (!achievements.courses) {
        achievements.courses = {};
    }

    for (const course of getNodesAsArray(data, 'course_data')) {
        const id = $(course).number('course_id');
        const clear_type = $(course).number('clear_type');
        const clear_rank = $(course).number('clear_rank');
        const total_score = $(course).number('total_score');
        const update_count = $(course).number('update_count');
        const sheet_num = $(course).number('sheet_num');

        achievements.courses[`${id}:${sheet_num}`] = {
            clear_type,
            clear_rank,
            total_score,
            update_count,
            sheet_num,
        };
    }

    // fes
    if (!achievements.fes) {
        achievements.fes = {};
    }

    for (const fesElt of getNodesAsArray(data, 'fes')) {
        const id = $(fesElt).number('fes_id');
        const chapter_index = $(fesElt).number('chapter_index');
        const gauge_point = $(fesElt).number('gauge_point');
        const is_cleared = $(fesElt).bool('is_cleared');

        achievements.fes[id] = {
            chapter_index,
            gauge_point,
            is_cleared,
        };
    }

    // items
    if (!achievements.items) {
        achievements.items = {};
    }

    for (const item of getNodesAsArray(data, 'item')) {
        const type = $(item).number('type');
        const id = $(item).number('id');
        const param = $(item).number('param');

        const key = `${type}:${id}`;
        // the forced unlock echoed back
        if (!isModern(version) && type == 0 && id <= GAME_MAX_MUSIC_ID[version] && U.GetConfig("enable_force_unlock")) continue;

        achievements.items[key] = param;
    }

    // charas
    if (!achievements.charas) {
        achievements.charas = {};
    }

    for (const chara of getNodesAsArray(data, 'chara_param')) {
        const id = $(chara).number('chara_id');
        const param = $(chara).number('friendship');

        achievements.charas[id] = param;
    }

    // NAVI-kun
    const naviData = _.get(data, 'navi_data');
    if (naviData) {
        const points = _.get(naviData, 'raisePoint.@content');
        if (_.isArray(points) && points.length == 5) {
            params.params.navi_points = points.map(Number);
        }
        let navis = _.get(naviData, 'navi_param', []);
        if (!_.isArray(navis)) navis = [navis];
        if (!achievements.navi) achievements.navi = {};
        for (const navi of navis) {
            const id = $(navi).number('navi_id', -1);
            if (id >= 0) achievements.navi[id] = $(navi).number('friendship', 0);
        }
    }

    // stamps
    if (!achievements.stamps) {
        achievements.stamps = { '0': 0 };
    }

    for (const stamp of getNodesAsArray(data, 'stamp')) {
        const id = $(stamp).number('stamp_id');
        const cnt = $(stamp).number('cnt');

        achievements.stamps[id] = cnt;
        if (id !== undefined && cnt !== undefined) (achievements as any).stamp_last = { id, cnt };
    }

    // Daily missions (a mission id 0 is what the game sends when it got none: skipped)
    if (!isModern(version)) {
        const day = new Date();
        const dayKey = `${day.getFullYear()}-${day.getMonth() + 1}-${day.getDate()}`;
        let daily = (achievements as any).daily_missions;
        if (!daily || daily.date != dayKey) daily = { date: dayKey, list: {} };
        let missions = _.get(data, 'mission', []);
        if (!_.isArray(missions)) missions = [missions];
        for (const mission of missions) {
            const id = $(mission).number('mission_id', 0);
            if (id > 0) {
                daily.list[id] = { points: $(mission).number('gauge_point', 0), complete: $(mission).number('mission_comp', 0) };
            }
        }
        (achievements as any).daily_missions = daily;
    }

    // riddles (v26, and UniLab)
    if (version == 'v26' || version == 'v27') {
        const playedRiddle = <number>params.params.sp_riddles_id;
        let riddlesData = _.get(data, 'riddles_data', []);
        if (!achievements.riddles) {
            achievements.riddles = {};
        }

        let i = 0;
        for (const riddle of getNodesAsArray(riddlesData, 'sp_riddles')) {
            const kaimei_gauge = $(riddle).number('kaimei_gauge', 0);
            const is_cleared = $(riddle).bool('is_cleared');
            const riddles_cleared = $(riddle).bool('riddles_cleared');
            let select_count = $(riddle).number('select_count', 0);
            const other_count = $(riddle).number('other_count', 0);

            if (riddles_cleared || select_count >= 3) {
                // Show all hint if riddle cleared.
                select_count = 3
            } else if (playedRiddle == i) {
                // Add a hint if riddle is select. 
                select_count++;
            }

            achievements.riddles[i] = {
                kaimei_gauge,
                is_cleared,
                riddles_cleared,
                select_count,
                other_count,
            };
            i++;
        }
    }

    // Unilab
    if (version == 'v27') {
        let eventData = _.get(data, 'event_p27', []);

        if (_.isNil(achievements.team)) {
            achievements.team = [];
        }
        for (const team of getNodesAsArray(eventData, 'team')) {
            const team_id = $(team).number('team_id');
            const ex_no = $(team).number('ex_no');
            const point = $(team).number('point');
            const is_cleared = $(team).bool('is_cleared');

            let savedTeam = _.find(achievements.team, {'ex_no': ex_no});
            if(_.isUndefined(savedTeam)) {
                achievements.team.push({
                    team_id,
                    ex_no,
                    point,
                    is_cleared
                });
            } else {
                savedTeam.team_id = team_id;
                savedTeam.point = point;
                savedTeam.is_cleared = is_cleared;
            }
        }

        if (_.isNil(achievements.battery)) {
            achievements.battery = [];
        }
        const savedBatteries = getNodesAsArray(eventData, 'battery');
        if (savedBatteries.length > 0) {
            // The bonus goes out with the credit's energy. The game's own today_first_play is not read:
            // it writes the field without setting it.
            params.params.battery_daily_bonus_date = getGameDay();
        }
        for (const battery of savedBatteries) {
            const battery_id = $(battery).number('battery_id');
            const energy = $(battery).number('energy');
            const is_cleared = $(battery).bool('is_cleared');

            let savedBattery = _.find(achievements.battery, {'battery_id': battery_id});
            if(_.isUndefined(savedBattery)) {
                achievements.battery.push({
                    battery_id,
                    energy,
                    is_cleared
                });
            } else {
                savedBattery.energy = energy;
                savedBattery.is_cleared = is_cleared;
            }
        }
    }

    // Jam&Fizz
    if (version == 'v28') {
        // a write without this node (e.g. only ex_info) leaves the event data as it is
        const eventData = _.isPlainObject(_.get(data, 'event_p28')) ? _.get(data, 'event_p28') : {};

        // A true daily-bonus flag is echoed in the session-end write after
        // the award is processed. Save the day separately so the next login
        // on the same day receives false, while tomorrow becomes eligible.
        const gameDay = getGameDay();
        if ($(eventData).bool('burger_daily_bonus')) {
            params.params.burger_daily_bonus_date = gameDay;
        }
        if ($(eventData).bool('neko_daily_bonus')) {
            params.params.neko_daily_bonus_date = gameDay;
        }

        if (_.isNil(achievements.order)) {
            achievements.order = [];
        }
        for (const order of getNodesAsArray(eventData, 'order')) {
            const id = $(order).number('id');
            const point = $(order).number('point');
            const patties = $(order).numbers('patties');
            const is_cleared = $(order).bool('is_cleared');

            let savedOrder = _.find(achievements.order, {'id': id});
            if(_.isUndefined(savedOrder)) {
                achievements.order.push({
                    id,
                    point,
                    patties,
                    is_cleared
                });
            } else {
                savedOrder.point = point;
                savedOrder.patties = patties;
                savedOrder.is_cleared = is_cleared;
            }
        }

        if (_.isNil(achievements.neon_lamp)) {
            achievements.neon_lamp = [];
        }
        for (const lamp of getNodesAsArray(eventData, 'neon_lamp')) {
            const id = $(lamp).number('id');
            const point = $(lamp).number('point');
            const is_cleared = $(lamp).bool('is_cleared');

            let savedLamp = _.find(achievements.neon_lamp, {'id': id});
            if(_.isUndefined(savedLamp)) {
                achievements.neon_lamp.push({
                    id,
                    point,
                    is_cleared
                });
            } else {
                savedLamp.point = point;
                savedLamp.is_cleared = is_cleared;
            }
        }

        if (_.isNil(achievements.neko_stamp)) {
            achievements.neko_stamp = [];
        }
        for (const stamp of getNodesAsArray(eventData, 'neko_stamp')) {
            const id = $(stamp).number('id');
            const point = $(stamp).number('point');
            const is_cleared = $(stamp).bool('is_cleared');

            let savedStamp = _.find(achievements.neko_stamp, {'id': id});
            if(_.isUndefined(savedStamp)) {
                achievements.neko_stamp.push({
                    id,
                    point,
                    is_cleared
                });
            } else {
                savedStamp.point = point;
                savedStamp.is_cleared = is_cleared;
            }
        }
    }

    // High Cheers: Pop'n Basket event.
    if (version == 'v29') {
        // a write without this node (e.g. only ex_info) leaves the event data as it is
        const eventData = _.isPlainObject(_.get(data, 'event_p29')) ? _.get(data, 'event_p29') : {};
        achievements.basket_id = $(eventData).number('basket_id', achievements.basket_id || 0);

        if (_.isNil(achievements.baskets)) {
            achievements.baskets = [];
        }
        for (const basket of getNodesAsArray(eventData, 'basket')) {
            const id = $(basket).number('id');
            const point = $(basket).number('point');
            const is_cleared = $(basket).bool('is_cleared');
            const savedBasket = _.find(achievements.baskets, { id });
            if (_.isUndefined(savedBasket)) {
                achievements.baskets.push({ id, point, is_cleared });
            } else {
                savedBasket.point = point;
                savedBasket.is_cleared = is_cleared;
            }
        }
        const ensta = getNodesAsArray(eventData, 'ensta').filter(e => _.isPlainObject(e));
        if (ensta.length) {
            achievements.ensta = ensta.map(e => ({ serial_code: $(e).str('serial_code', ''), checked: $(e).bool('checked') }));
        }
        saveExInfo(achievements, data);

        // net VS record (ojama_condition comes as a comma separated string, the game reads it back as s8[74])
        const netvs = _.get(data, 'netvs');
        if (_.isPlainObject(netvs)) {
            const list = (name: string) => {
                const raw = _.get(netvs, `${name}.@content`);
                if (_.isArray(raw)) return raw.map(Number);
                if (typeof raw == 'string' || typeof raw == 'number') return String(raw).split(/[\s,]+/).filter(v => v !== '').map(Number);
                return undefined;
            };
            const saved = params.params.m39_netvs || {};
            for (const name of ['record', 'ojama_condition', 'set_ojama', 'set_recommend']) {
                const value = list(name);
                if (value && value.every(v => Number.isFinite(v))) saved[name] = value;
            }
            const plays = $(netvs).number('netvs_play_cnt', NaN);
            if (Number.isFinite(plays)) saved.netvs_play_cnt = plays;
            params.params.m39_netvs = saved;
        }
    }

    await utils.writeParams(refid, version, params);
    await utils.writeAchievements(refid, version, achievements);
    await stats.recordCredit(refid, version, params.params.chara);
    });

    send.success();
};

/**
 * Handler for sending rivals
 */
const friend = async (req: EamuseInfo, data: any, send: EamuseSend): Promise<any> => {
    const refid = $(data).attr()['ref_id'];
    const no = parseInt($(data).attr()['no'], 10);
    const version = getVersion(req);

    const rivals = await utils.readRivals(refid);

    if (isNaN(no) || no < 0 || no >= rivals.rivals.length) {
        send.object({ result: K.ITEM('s8', 2) });
        return;
    }

    const profile = await utils.readProfile(rivals.rivals[no]);
    const params = await utils.readParams(rivals.rivals[no], version);

    const friend = {
        friend: {
            no: K.ITEM('s16', no),
            g_pm_id: K.ITEM('str', profile.friendId),
            name: K.ITEM('str', profile.name),
            chara_num: K.ITEM('s16', _.defaultTo(params.params.chara, -1)),
            // the name Jam&Fizz / High Cheers were tested with, kept next to chara_num
            ...(isModern(version) ? { chara: K.ITEM('s16', params.params.chara || -1) } : {}),
            is_open: K.ITEM('s8', 1),
            ...(version == 'v29' ? {
                nice: K.ARRAY('s16', (_.isArray(params.params.nice) ? params.params.nice : [])
                    .slice(0, 100).concat(Array(100).fill(-1)).slice(0, 100)),
            } : {}),
            // a rival's records of this version only (score sharing applies to the player's own records)
            music: await getScores(rivals.rivals[no], version, true, true, isOmniRequest(req)),
        }
    }

    send.object(friend);
}

const getPhase = (version: String): Phase[] => {
    let phase = [];
    switch(version) {
        case 'v29':
            phase = PHASE['v29'];
            break;
        case 'v28':
            phase = PHASE['v28'];
        case 'v27':
            phase = _.unionBy(phase, PHASE['v27'], 'id');
            break;
        case 'v26':
            phase = PHASE['v26'];
        case 'v25':
            phase = _.unionBy(phase, PHASE['v25'], 'id');
        case 'v24':
            phase = _.unionBy(phase, PHASE['v24'], 'id');
    }
    return _.sortBy(phase, 'id');
}

const getExtraData = (version: String, full: boolean = false): ExtraData => {
    // always a new object: merging into EXTRA_DATA_COMMON changed it for every version
    if (full) {
        return _.merge({}, EXTRA_DATA_COMMON, EXTRA_DATA_V29, EXTRA_DATA_V28, EXTRA_DATA_V27, EXTRA_DATA_V26);
    }
    switch (version) {
        case 'v29':
            return _.merge({}, EXTRA_DATA_COMMON, EXTRA_DATA_MODERN_DEFAULTS, EXTRA_DATA_V29);
        case 'v28':
            return _.merge({}, EXTRA_DATA_COMMON, EXTRA_DATA_MODERN_DEFAULTS, EXTRA_DATA_V28);
        case 'v27':     // UniLab also has the event2021 / sp_riddles_id fields of Kaimei
            return _.merge({}, EXTRA_DATA_COMMON, EXTRA_DATA_V26, EXTRA_DATA_V27);
        case 'v26':
            return _.merge({}, EXTRA_DATA_COMMON, EXTRA_DATA_V26);
    }
    return _.merge({}, EXTRA_DATA_COMMON);
}

/** An array of exactly `length` numbers, padded with `fill`. */
const fixedArray = (value: any, length: number, fill: number): number[] =>
    (_.isArray(value) ? value.map(Number) : []).slice(0, length).concat(Array(length).fill(fill)).slice(0, length);

/** ex_info nodes of a High Cheers request, kept per song (the game may send only the songs it changed). */
const saveExInfo = (achievements: AchievementsUsaneko, data: any) => {
    const nodes = getNodesAsArray(data, 'ex_info').filter(e => _.isPlainObject(e));
    if (!nodes.length) return false;
    if (!achievements.ex_info) achievements.ex_info = {};
    for (const node of nodes) {
        const music = $(node).number('music_num', -1);
        if (!(music >= 0)) continue;
        achievements.ex_info[music] = {
            point: $(node).number('point', 0),
            ex_gauge_lv: fixedArray($(node).numbers('ex_gauge_lv'), 4, 4),
            clear_lv: fixedArray($(node).numbers('clear_lv'), 4, 0),
        };
    }
    return true;
};

const getNodesAsArray = (data: any, nodeName: string): any[] => {
    let elements = _.get(data, nodeName, []);
    if (!_.isArray(elements)) {
        elements = [elements];
    }

    return elements;
}

//////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

const isOmniRequest = (req: EamuseInfo): boolean =>
    req.model.indexOf('J:A:X') >= 0 ||
    req.model.indexOf('J:B:X') >= 0 ||
    req.model.indexOf('J:C:X') >= 0;

const getVersion = (req: EamuseInfo): string => {
    const date: number = parseInt(req.model.match(/:(\d*)$/)[1]);
    // High Cheers starts at the 2025-12-18 M39 build.
    if (req.model.startsWith('M39:') && date >= 2025121800) {
        return 'v29';
    } else if (date >= 2024092500) {
        return 'v28';
    } else if (date >= 2022091300 && date < 2024092500) {
        return 'v27';
    } else if (date >= 2021042600 && date < 2022091300) {
        return 'v26';
    } else if (date >= 2018101700 && date < 2021042600 ) {
        return 'v25';
    } else {
        return 'v24';
    }
}

const GAME_MAX_MUSIC_ID = {
    v24: 1704,
    v25: 1877,
    v26: 2019,
    v27: 2188,
    v28: 2259,
    // Confirmed from M39's built-in Music Checker.
    v29: 2373
}

// The last chart number the game keeps per song (High Cheers has 7 chart slots, popn.dll 0xb49b0)
const MAX_SHEET = {
    v24: 3, v25: 3, v26: 3, v27: 3, v28: 3,
    v29: 6,
};

// High Cheers songs with music flag 0x20000 (popn.dll 2026041500, music table at 0x7061fc + id * 0x138):
// playable only when info.common lists them in license_music
const LICENSE_MUSIC_V29 = [670, 2208, 2236, 2257, 2272, 2286, 2288, 2289, 2290, 2309, 2312, 2313, 2314, 2316, 2318, 2319, 2320, 2321];

const GAME_MAX_DECO_ID = {
    v24: 97,
    v25: 133,
    v26: 133,
    v27: 109,
    v28: 81,
    v29: 81
}

const createDefaultAchievements = (version: string): AchievementsUsaneko => ({
    collection: 'achievements',
    version: version as AchievementsUsaneko['version'],
    areas: {},
    courses: {},
    fes: {},
    items: {},
    charas: {},
    stamps: {},
    riddles: {},
    missions: {},
    team: [],
    battery: [],
    order: [],
    neon_lamp: [],
    neko_stamp: [],
    basket_id: 0,
    baskets: []
});

const PHASE = {
    v24: [
        { id: 0, p: 11 },  // Default song phase availability (0-11)
        { id: 1, p: 2 },   // Unknown event (0-2)
        { id: 2, p: 2 },   // Holiday Greeting (0-2)
        { id: 3, p: 4 },   // Unknown event (0-2)
        { id: 4, p: 1 },   // Unknown event (0-1)
        { id: 5, p: 0 },   // Enable Net Taisen (0-1)
        { id: 6, p: 1 },   // Enable NAVI-kun shunkyoku toujou, allows song 1608 to be unlocked (0-1)
        { id: 7, p: 1 },   // Unknown event (0-1)
        { id: 8, p: 2 },   // Unknown event (0-2)
        { id: 9, p: 2 },   // Daily Mission (0-2)
        { id: 10, p: 15 }, // NAVI-kun Song phase availability (0-15)
        { id: 11, p: 1 },  // Unknown event (0-1)
        { id: 12, p: 2 },  // Unknown event (0-2)
        { id: 13, p: 1 },  // Enable Pop'n Peace preview song (0-1)
    ],
    v25: [
        { id: 0, p: 23 },  // Default song phase availability (0-23)
        { id: 1, p: 4 },   // Unknown event (0-4)
        { id: 10, p: 30 }, // NAVI-kun Song phase availability (0-30)
        { id: 14, p: 39 }, // Stamp Card Rally (0-39)
        { id: 15, p: 2 },  // Unknown event (0-2)
        { id: 16, p: 3 },  // Unknown event (0-3)
        { id: 17, p: 8 },  // Unknown event (0-8)
        { id: 18, p: 1 },  // FLOOR INFECTION event (0-1)
        { id: 19, p: 1 },  // Pop'n music × NOSTALGIA kyouenkai (0-1)
        { id: 20, p: 13 }, // Event archive (0-13)
        { id: 21, p: 20 }, // Pop'n event archive (0-20)
        { id: 22, p: 2 },  // バンめし♪ ふるさとグランプリ (0-2)
        { id: 23, p: 1 },  // いちかのBEMANI投票選抜戦2019 (0-1)
        { id: 24, p: 1 },  // ダンキラ!!! × pop'n music (0-1)
    ],
    v26: [
        { id: 0, p: 30 },  // Music phase (0: No unlock, 1-30: steps)
        { id: 25, p: 62 }, // M&N event (0: disable, 62: all characters)
        { id: 26, p: 3 },  // Unknown event (0-3)
        { id: 27, p: 2 },  // peace soundtrack hatsubai kinen SP (0: not started, 1: enabled, 2: ended)
        { id: 28, p: 2 },  // MZD no kimagure tanteisha joshu (0: not started, 1: enabled, 2: ended)
        { id: 29, p: 5 },  // Shutchou! pop'n quest Lively (0: not started, 1-4: step enabled, 5: ended)
        { id: 30, p: 6 },  // Shutchou! pop'n quest Lively II (0: not started, 1-5: step enabled, 6: ended)
    ],
    v27: [
        { id: 0, p: 6 },  // Music phase (0: No unlock, 1-6: steps)
        { id: 1, p: 6 },  // Permanent song unlocks (0-6)
        { id: 2, p: 4 },  // KAC 2023 (0/2/4: disabled, 1: Caldwell 99, 3: Hexer / mathematical good-bye)
        { id: 3, p: 0 },  // Net Taisen (0: diabled, 1: enabled, 2: enabled + local)
        { id: 4, p: 7 },  // Paseli Festival Attract mode ads (1/5/7: disabled, others : show specific ad)
        { id: 5, p: 48 }, // Narunaru♪ UniLab jikkenshitsu! event (0: not started, 1-47: steps, 48: ended)
        { id: 6, p: 2 },  // Super Unilab BOOST! (0: disabled, 1: enabled, 2: ended)
        { id: 7, p: 6 },  // Shutchou! pop'n quest Lively II ~nostalgia~ (0: disabled, 1-5: steps, 6: ended)
        { id: 8, p: 2 },  // Attract mode ad campaign (0: disabled, 1: enabled, 2: ended)
        { id: 9, p: 44 }, // Kakusei no Elem event (0: not started, 1-44: steps)
        { id: 10, p: 1 }, // Awakening Elem (0: disabled, 1: enabled)
        { id: 11, p: 2 }, // CanCan's Super Awakening Boost (0: disabled, 1: enabled, 2: ended)
        { id: 12, p: 2 }, // BEMANI Pro League 3 ad in attract mode (0: disabled, 1: enabled, 2: ended)
        { id: 13, p: 2 }, // Unknown event (0-2)
    ],
    // High Cheers takes event ids 0-7 only (popn.dll 0x93f60) and clamps each to its last state
    // (states per id: 8, 2, 4, 0, 12, 3, 2, 2, table at 0x5f4ac0)
    v29: [
        { id: 0, p: 7 },   // song unlocks, 1-7: steps (also picks the title demos)
        { id: 1, p: 1 },   // 1: about 115 older songs (2040-2187) unlocked for good
        { id: 2, p: 3 },   // extra / super extra stage songs per step (0-3), music select theme
        { id: 3, p: 0 },   // national VS (always off in this build)
        { id: 4, p: 11 },  // Hit Popkun event, 1-11: steps (10 and 11 unlock 2303, 2296, 2340)
        { id: 5, p: 2 },   // music select categories -82 / -83, not added at 2 (meaning unknown, value as before)
        { id: 6, p: 1 },   // attract demo 12
        { id: 7, p: 1 },   // mode select slots 4 and 5 (with the operator setting)
    ],
    v28: [
        { id: 0, p: 12 },  // Music phase (0: No unlock, 1-12: steps)
        { id: 1, p: 9 },   // Permanent song unlocks (0-9)
        { id: 4, p: 9 },   // Paseli Festival Attract mode ads (1/5/7/9: disabled, others : show specific ad)
        { id: 14, p: 4 },  // Unknown event (0-4)
        { id: 15, p: 33 }, // Poppin' Burger (0: disabled, 1-33: steps)
        { id: 16, p: 2 },  // Unknown event (0-2)
        { id: 17, p: 0 },  // GW Fair limited boost topping (0: disabled, 1: enabled)
        { id: 18, p: 3 },  // Unknown event (0-3)
    ]
}

const EXTRA_DATA_COMMON: ExtraData = {
    play_id: { type: 's32', path: 'account', default: 0 },
    start_type: { type: 's8', path: 'account', default: 0 },
    tutorial: { type: 's16', path: 'account', default: -1 },
    area_id: { type: 's16', path: 'account', default: 51 },
    read_news: { type: 's16', path: 'account', default: 0 },
    nice: { type: 's16', path: 'account', default: Array(30).fill(-1), isArray: true },
    favorite_chara: { type: 's16', path: 'account', default: Array(20).fill(-1), isArray: true },
    special_area: { type: 's16', path: 'account', default: Array(8).fill(-1), isArray: true },
    chocolate_charalist: { type: 's16', path: 'account', default: Array(5).fill(-1), isArray: true },
    chocolate_sp_chara: { type: 's32', path: 'account', default: -1 },
    chocolate_pass_cnt: { type: 's32', path: 'account', default: 0 },
    chocolate_hon_cnt: { type: 's32', path: 'account', default: 0 },
    chocolate_giri_cnt: { type: 's32', path: 'account', default: 0 },
    chocolate_kokyu_cnt: { type: 's32', path: 'account', default: 0 },
    teacher_setting: { type: 's16', path: 'account', default: Array(10).fill(-1), isArray: true },
    welcom_pack: { type: 'bool', path: 'account', default: 0 },
    use_navi: { type: 's16', path: 'account', default: 0 },
    ranking_node: { type: 's32', path: 'account', default: 0 },
    chara_ranking_kind_id: { type: 's32', path: 'account', default: 0 },
    navi_evolution_flg: { type: 's8', path: 'account', default: 0 },
    ranking_news_last_no: { type: 's32', path: 'account', default: 0 },
    power_point: { type: 's32', path: 'account', default: 0 },
    player_point: { type: 's32', path: 'account', default: 300 },
    power_point_list: { type: 's32', path: 'account', default: Array(20).fill(-1), isArray: true },

    mode: { type: 'u8', path: 'config', default: 0 },
    // -1 = nothing chosen yet: the game then starts on its own default (Nyami), not on character 0
    chara: { type: 's16', path: 'config', default: -1 },
    music: { type: 's16', path: 'config', default: -1 },
    sheet: { type: 'u8', path: 'config', default: 0 },
    category: { type: 's8', path: 'config', default: -1 },
    sub_category: { type: 's8', path: 'config', default: -1 },
    chara_category: { type: 's8', path: 'config', default: -1 },
    course_id: { type: 's16', path: 'config', default: -1 },
    course_folder: { type: 's8', path: 'config', default: -1 },
    ms_banner_disp: { type: 's8', path: 'config', default: -1 },
    ms_down_info: { type: 's8', path: 'config', default: -1 },
    ms_side_info: { type: 's8', path: 'config', default: -1 },
    ms_raise_type: { type: 's8', path: 'config', default: -1 },
    ms_rnd_type: { type: 's8', path: 'config', default: -1 },
    banner_sort: { type: 's8', path: 'config', default: -1 },

    hispeed: { type: 's16', path: 'option', default: 10 },
    popkun: { type: 'u8', path: 'option', default: 0 },
    hidden: { type: 'bool', path: 'option', default: 0 },
    hidden_rate: { type: 's16', path: 'option', default: -1 },
    sudden: { type: 'bool', path: 'option', default: 0 },
    sudden_rate: { type: 's16', path: 'option', default: -1 },
    randmir: { type: 's8', path: 'option', default: 0 },
    gauge_type: { type: 's8', path: 'option', default: 0 },
    ojama_0: { type: 'u8', path: 'option', default: 0 },
    ojama_1: { type: 'u8', path: 'option', default: 0 },
    forever_0: { type: 'bool', path: 'option', default: 0 },
    forever_1: { type: 'bool', path: 'option', default: 0 },
    full_setting: { type: 'bool', path: 'option', default: 0 },
    judge: { type: 'u8', path: 'option', default: 0 },
    guide_se: { type: 's8', path: 'option', default: 0 },

    ep: { type: 'u16', path: 'info', default: 0 },

    effect_left: { type: 'u16', path: 'customize', default: 0 },
    effect_center: { type: 'u16', path: 'customize', default: 0 },
    effect_right: { type: 'u16', path: 'customize', default: 0 },
    hukidashi: { type: 'u16', path: 'customize', default: 0 },
    comment_1: { type: 'u16', path: 'customize', default: 0 },
    comment_2: { type: 'u16', path: 'customize', default: 0 },
}

// Jam&Fizz and High Cheers keep the defaults they were tested with on real cabinets
// (the -1 defaults above come from the bemaniutils comparison of usaneko..UniLab).
// High Cheers overrides `chara` and `music` again in EXTRA_DATA_V29.
const EXTRA_DATA_MODERN_DEFAULTS: ExtraData = {
    nice: { type: 's16', path: 'account', default: Array(100).fill(-1), isArray: true },
    chocolate_sp_chara: { type: 's32', path: 'account', default: 0 },
    chara: { type: 's16', path: 'config', default: 0 },
    music: { type: 's16', path: 'config', default: 0 },
    category: { type: 's8', path: 'config', default: 0 },
    sub_category: { type: 's8', path: 'config', default: 0 },
    chara_category: { type: 's8', path: 'config', default: 0 },
    ms_banner_disp: { type: 's8', path: 'config', default: 0 },
    ms_down_info: { type: 's8', path: 'config', default: 0 },
    ms_side_info: { type: 's8', path: 'config', default: 0 },
    ms_raise_type: { type: 's8', path: 'config', default: 0 },
    ms_rnd_type: { type: 's8', path: 'config', default: 0 },
    banner_sort: { type: 's8', path: 'config', default: 0 },
    course_id: { type: 's16', path: 'config', default: 0 },
    course_folder: { type: 's8', path: 'config', default: 0 },
};

const EXTRA_DATA_V26: ExtraData = {
    card_again_count: { type: 's16', path: 'account', default: 0 },
    sp_riddles_id: { type: 's16', path: 'account', default: -1 },
    point: { type: 'u32', path: 'event2021', default: 0 }, // for peace soundtrack hatsubai kinen SP
    step: { type: 'u8', path: 'event2021', default: 0 }, // for Shutchou! pop'n quest Lively
    quest_point: { type: 'u32', path: 'event2021', default: Array(8).fill(0), isArray: true }, // for Shutchou! pop'n quest Lively
    step_nos: { type: 'u8', path: 'event2021', default: 0 }, // for Shutchou! pop'n quest Lively II
    quest_point_nos: { type: 'u32', path: 'event2021', default: Array(13).fill(0), isArray: true }, // for Shutchou! pop'n quest Lively II
}

const EXTRA_DATA_V27: ExtraData = {
    lift: { type: 'bool', path: 'option', default: 0 },
    lift_rate: { type: 's16', path: 'option', default: 0 },
    team_id: { type: 's16', path: 'event_p27', default: 0 },
    select_battery_id: { type: 's16', path: 'event_p27', default: 1 },
}

const EXTRA_DATA_V28: ExtraData = {
    // Fields still emitted by Jam&Fizz after being introduced in prior
    // releases. Keep them in the v28 read response as well as accepting them
    // in player24.write.
    card_again_count: { type: 's16', path: 'account', default: 0 },
    sp_riddles_id: { type: 's16', path: 'account', default: -1 },
    power_point_list: { type: 's32', path: 'account', default: Array(20).fill(0), isArray: true },
    sc_news_no: { type: 's32', path: 'account', default: -1 },
    guide_se_vol: { type: 'u8', path: 'option', default: 3 },
    lift: { type: 'bool', path: 'option', default: 0 },
    lift_rate: { type: 's16', path: 'option', default: 0 },
    burger_daily_bonus: { type: 'bool', path: 'event_p28', default: true },
    current_order: { type: 's16', path: 'event_p28', default: Array(3).fill(-1), isArray: true },
    neko_daily_bonus: { type: 'bool', path: 'event_p28', default: true },
}

// Fields observed in High Cheers (M39) player.write requests.
const EXTRA_DATA_V29: ExtraData = {
    // Carried forward settings which M39 still requires, excluding the
    // Jam&Fiz-only event_p28 data.
    sc_news_no: { type: 's32', path: 'account', default: 0 },
    latest_music: { type: 's16', path: 'account', default: Array(30).fill(-1), isArray: true },
    // High Cheers expanded this from the 20-entry player24 layout.
    favorite_chara: { type: 's16', path: 'account', default: Array(100).fill(-1), isArray: true },
    // defaults of a card High Cheers never saved: the game's own (its account / config tables in popn.dll)
    popn_class: { type: 's8', path: 'account', default: -1 },
    // -1 = nothing chosen yet, as in usaneko..UniLab. High Cheers takes negative numbers as special values
    // (popn.dll: character -7..-1 pass 0x18005d640 and -1 shows the "welcome" picture, 0x18005eb1a; song numbers
    // down to -85 pass 0x180076670 and a negative saved song means "none", 0x1800ae1d6). With 0 a new card started on
    // character 0 (bamb_1a) with the cursor on song 0.
    chara: { type: 's16', path: 'config', default: -1 },
    music: { type: 's16', path: 'config', default: -1 },
    read_policy: { type: 's16', path: 'account', default: 0 },
    language: { type: 's8', path: 'account', default: -1 },
    // `ep` is the six-segment 超EXTRA gauge. `estatus` is the companion
    // state flag sent at the end of a High Cheers session; both must round
    // trip or the cabinet resets the gauge / skips Super Extra eligibility.
    estatus: { type: 'u16', path: 'info', default: 0 },
    guide_se_vol: { type: 'u8', path: 'option', default: 3 },
    lift: { type: 'bool', path: 'option', default: 0 },
    lift_rate: { type: 's16', path: 'option', default: 0 },
    disp_setting: { type: 's8', path: 'config', default: 0 },
    h_vol: { type: 's8', path: 'config', default: 1 },
    hiscore_disp: { type: 'bool', path: 'config', default: 0 },
    lane_type: { type: 's8', path: 'config', default: 0 },
    // lane brightness 100 - 0 and key beam 120 - -20 (official guide); the game starts both at 100
    brightness: { type: 's8', path: 'config', default: 100 },
    key_beam: { type: 's8', path: 'config', default: 100 },
    lane_line: { type: 's8', path: 'config', default: 1 },
    judge_ad: { type: 's8', path: 'option', default: 0 },
    roof: { type: 's16', path: 'option', default: 0 },
    long_pop: { type: 's8', path: 'option', default: 1 },
    seal_0: { type: 'u16', path: 'customize', default: 0 },
    seal_1: { type: 'u16', path: 'customize', default: 0 },
    seal_2: { type: 'u16', path: 'customize', default: 0 },
    seal_3: { type: 'u16', path: 'customize', default: 0 },
    seal_4: { type: 'u16', path: 'customize', default: 0 },
    seal_5: { type: 'u16', path: 'customize', default: 0 },
    seal_6: { type: 'u16', path: 'customize', default: 0 },
    seat: { type: 'u16', path: 'customize', default: 0 },
    touch_th: { type: 'u16', path: 'customize', default: 0 },
    lane_cover: { type: 'u16', path: 'customize', default: 0 },
    stage_bk: { type: 'u16', path: 'customize', default: 0 },
    highlight: { type: 'u16', path: 'customize', default: 0 },
}
