/**
 * Course results and course rankings (Lapistoria and later).
 *
 * The games send a course result with `write_course` (Lapistoria, and eclale and later together with
 * `update_ranking`) and show the answer as the course ranking (all players / same prefecture / same shop).
 * Every result is kept per card, version and course (collection 'course'); the rankings are made from
 * the cards of this server. Lapistoria and eclale also read the results back in the profile (`course`).
 * From usaneko on the game keeps its own copy in the profile (`course_data`, see usaneko.ts).
 */
import * as utils from "./utils";

interface CourseResult {
    total_score: number,
    stage_score: number[],     // stage 1-4
    clear_medal: number,
    clear_norma: number,
    clear_type: number,
    clear_rank: number,
    max_combo: number,
    sheet_num: number,
    play_cnt: number,
    pref: number,
    loc: string,
}

interface CourseDoc {
    collection: 'course',
    version: string,
    refid: string,
    name: string,
    chara: number,
    courses: { [course_id: string]: CourseResult },
}

const readDoc = async (refid: string, version: string): Promise<CourseDoc> => {
    const d = await DB.FindOne<CourseDoc>(refid, { collection: 'course', version });
    return d || { collection: 'course', version, refid, name: '', chara: -1, courses: {} };
};

const asList = (v: any): any[] => (v === undefined || v === null ? [] : _.isArray(v) ? v : [v]);

/** A number from the request, or undefined when the game did not send that field. */
const num = (data: any, name: string): number | undefined => {
    if (_.get(data, name) === undefined) return undefined;
    const v = $(data).number(name, NaN);
    return isNaN(v) ? undefined : v;
};

/** Stage scores, either as stage1_score..stage4_score or as <stage><stage/><score/></stage> nodes. */
const stageScores = (data: any): number[] | undefined => {
    const direct = [1, 2, 3, 4].map(i => num(data, `stage${i}_score`));
    if (direct.some(v => v !== undefined)) return direct.map(v => v || 0);
    const nodes = asList(_.get(data, 'stage'));
    if (!nodes.length) return undefined;
    const pairs = nodes.map(n => [$(n).number('stage', -1), $(n).number('score', 0)]).filter(p => p[0] >= 0);
    if (!pairs.length) return undefined;
    const base = Math.min(...pairs.map(p => p[0])) >= 1 && !pairs.some(p => p[0] > 4) && pairs.some(p => p[0] == 4) ? 1 : 0;
    const out = [0, 0, 0, 0];
    for (const [s, score] of pairs) if (s - base >= 0 && s - base < 4) out[s - base] = score;
    return out;
};

/**
 * Store one course result. Keeps the best total (and the stage scores of that play), the best
 * medal/norma/combo/clear, and counts the plays when `countPlay` is set.
 * Returns the course id, or undefined when the request had no course in it.
 */
const store = async (req: EamuseInfo, data: any, refid: string, version: string, countPlay: boolean, bySheet: boolean): Promise<string | undefined> => {
    const id = _.defaultTo(num(data, 'course_id'), num(data, 'data_id'));
    if (id === undefined || id < 0) return undefined;
    const sheet = num(data, 'sheet_num');
    const key = bySheet && sheet !== undefined ? `${id}:${sheet}` : String(id);

    const doc = await readDoc(refid, version);
    const profile = await utils.readProfile(refid);
    const params = await utils.readParams(refid, version);
    doc.refid = refid;
    doc.name = profile.name;
    doc.chara = _.get(params, 'params.chara', -1);

    const old: CourseResult = doc.courses[key] || {
        total_score: 0, stage_score: [0, 0, 0, 0], clear_medal: 0, clear_norma: 0, clear_type: 0, clear_rank: 0,
        max_combo: 0, sheet_num: 0, play_cnt: 0, pref: -1, loc: '',
    };
    const total = num(data, 'total_score');
    const stages = stageScores(data);
    const better = total !== undefined && total >= old.total_score;
    const max = (name: string, was: number) => Math.max(was || 0, _.defaultTo(num(data, name), 0));

    doc.courses[key] = {
        total_score: better ? total : old.total_score,
        stage_score: better && stages ? stages : old.stage_score,
        clear_medal: max('clear_medal', old.clear_medal),
        clear_norma: max('clear_norma', old.clear_norma),
        clear_type: max('clear_type', old.clear_type),
        clear_rank: max('clear_rank', old.clear_rank),
        max_combo: max('max_combo', old.max_combo),
        sheet_num: _.defaultTo(num(data, 'sheet_num'), old.sheet_num),
        play_cnt: old.play_cnt + (countPlay ? 1 : 0),
        pref: _.defaultTo(num(data, 'pref'), old.pref),
        loc: $(data).str('location_id') || $(data).str('loc_id') || old.loc || 'local',
    };
    await DB.Upsert<CourseDoc>(refid, { collection: 'course', version }, doc);
    return key;
};

interface Ranked { doc: CourseDoc, result: CourseResult }

/** All results of one course, best first. */
const results = async (version: string, key: string): Promise<Ranked[]> =>
    (await DB.Find<CourseDoc>(null, { collection: 'course', version }))
        .filter(d => d.courses && d.courses[key])
        .map(d => ({ doc: d, result: d.courses[key] }))
        .sort((a, b) => b.result.total_score - a.result.total_score);

/** The ranking nodes of a write_course / update_ranking answer: one per ranking the player is in. */
const rankingNodes = (list: Ranked[], refid: string) => {
    const me = list.find(r => r.doc.refid == refid);
    if (!me) return {};
    const node = (sub: Ranked[]) => {
        const rank = sub.indexOf(me) + 1;
        return {
            name: K.ITEM('str', me.doc.name || ''),
            chara_num: K.ITEM('s16', _.defaultTo(me.doc.chara, -1)),
            stage1_score: K.ITEM('s32', me.result.stage_score[0] || 0),
            stage2_score: K.ITEM('s32', me.result.stage_score[1] || 0),
            stage3_score: K.ITEM('s32', me.result.stage_score[2] || 0),
            stage4_score: K.ITEM('s32', me.result.stage_score[3] || 0),
            total_score: K.ITEM('s32', me.result.total_score),
            clear_type: K.ITEM('u8', me.result.clear_type),
            clear_rank: K.ITEM('u8', me.result.clear_rank),
            player_count: K.ITEM('s16', Math.min(sub.length, 32767)),
            player_rank: K.ITEM('s16', Math.min(rank, 32767)),
        };
    };
    return {
        all_ranking: node(list),
        pref_ranking: node(list.filter(r => r.result.pref == me.result.pref)),
        location_ranking: node(list.filter(r => r.result.loc == me.result.loc)),
    };
};

/**
 * Handler for write_course / update_ranking: store the result, answer with the rankings.
 * @param versionOf the data version of the request ('v22', 'v23', ...)
 * @param countPlay whether this request counts as a play of the course
 * @param bySheet one ranking per course and difficulty (usaneko and later) instead of per course
 */
export const handler = (versionOf: (req: EamuseInfo) => string, countPlay: boolean, bySheet: boolean = false) =>
    async (req: EamuseInfo, data: any, send: EamuseSend): Promise<any> => {
        const refid = $(data).str('ref_id');
        if (!refid) return send.success();
        const version = versionOf(req);
        const key = await store(req, data, refid, version, countPlay, bySheet);
        if (key === undefined) return send.success();
        return send.object(rankingNodes(await results(version, key), refid));
    };

/** The best `n` results of one course key ("course" or "course:sheet"), with the card's name and character. */
export const top = async (version: string, key: string, n: number) =>
    (await results(version, key)).slice(0, n).map(r => ({
        name: r.doc.name,
        chara: r.doc.chara,
        total_score: r.result.total_score,
        clear_type: r.result.clear_type,
        clear_rank: r.result.clear_rank,
    }));

/** A card's saved course results of a version, keyed "course" or "course:sheet". */
export const savedCourses = async (refid: string, version: string): Promise<{ [key: string]: CourseResult }> => {
    const doc = await DB.FindOne<CourseDoc>(refid, { collection: 'course', version });
    return (doc && doc.courses) || {};
};

/** The `course` nodes of a Lapistoria / eclale profile. */
export const profileNodes = async (refid: string, version: string) => {
    const doc = await DB.FindOne<CourseDoc>(refid, { collection: 'course', version });
    if (!doc) return [];
    const out = [];
    for (const key in doc.courses) {
        const c = doc.courses[key];
        const list = await results(version, key);
        out.push({
            course_id: K.ITEM('s16', parseInt(key, 10)),
            clear_medal: K.ITEM('u8', c.clear_medal),
            clear_norma: K.ITEM('u8', c.clear_norma),
            stage1_score: K.ITEM('s32', c.stage_score[0] || 0),
            stage2_score: K.ITEM('s32', c.stage_score[1] || 0),
            stage3_score: K.ITEM('s32', c.stage_score[2] || 0),
            stage4_score: K.ITEM('s32', c.stage_score[3] || 0),
            total_score: K.ITEM('s32', c.total_score),
            max_cmbo: K.ITEM('s16', Math.min(c.max_combo, 32767)),     // sic, the name the game reads
            play_cnt: K.ITEM('s16', Math.min(c.play_cnt, 32767)),
            all_rank: K.ITEM('s16', Math.max(1, list.findIndex(r => r.doc.refid == refid) + 1)),
        });
    }
    return out;
};

/** conversion: a new profile for this version from an older one; the game sends the name and the character. */
export const conversion = (versionOf: (req: EamuseInfo) => string,
                           newPlayer: (req: EamuseInfo, data: any, send: EamuseSend) => Promise<any>) =>
    async (req: EamuseInfo, data: any, send: EamuseSend): Promise<any> => {
        const refid = $(data).str('ref_id');
        const chara = num(data, 'chara');
        if (refid && chara !== undefined && chara >= 0) {
            const version = versionOf(req);
            const params = await utils.readParams(refid, version);
            if (_.get(params, 'params.chara') === undefined || params.params.chara < 0) {
                params.params.chara = chara;
                await utils.writeParams(refid, version, params);
            }
        }
        return newPlayer(req, data, send);
    };
