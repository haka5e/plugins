// Node's Buffer, declared here because the developer mode (--dev) type-checks plugins without the Node typings.
declare const Buffer: any;
import { ExtraData } from "../models/common";
import * as utils from "./utils";
import * as stats from "./stats";

/**
 * Handler for getting the current state of the game.
 */
export const getInfo = async (req: EamuseInfo, data: any, send: EamuseSend): Promise<any> => {
    const result = {
        game_phase: K.ITEM('s32', 2),
        ir_phase: K.ITEM('s32', 0),
        event_phase: K.ITEM('s32', 5),
        netvs_phase: K.ITEM('s32', 0), // 1 to enable
        card_phase: K.ITEM('s32', 6),
        illust_phase: K.ITEM('s32', 2),
        psp_phase: K.ITEM('s32', 5),
        other_phase: K.ITEM('s32', 1),
        jubeat_phase: K.ITEM('s32', 1),
        public_phase: K.ITEM('s32', 3),
        kac_phase: K.ITEM('s32', 2),
        local_matching_enable: K.ITEM('s32', 0),
        n_matching_sec: K.ITEM('s32', 60),
        l_matching_sec: K.ITEM('s32', 60),
        is_check_cpu: K.ITEM('s32', 0),
        week_no: K.ITEM('s32', 0),
        team_day: K.ITEM('s32', 0),
        ng_illust: K.ARRAY('s32', Array(64).fill(-1)),
        sel_ranking: K.ARRAY('s16', stats.pad(await stats.hitChart(version, 10, GAME_MAX_MUSIC_ID - 1), 10)),
        up_ranking: K.ARRAY('s16', stats.pad(await stats.recentChart(version, 10, 7, GAME_MAX_MUSIC_ID - 1), 10)),
    };

    return send.object(result);
};

/**
 * Handler for new profile
 */
export const newPlayer = async (req: EamuseInfo, data: any, send: EamuseSend): Promise<any> => {
    const refid = $(data).str('ref_id');
    if (!refid) return send.deny();

    const name = $(data).str('name');

    send.object(await getProfile(refid, name));
};

/**
 * Handler for existing profile
 */
export const read = async (req: EamuseInfo, data: any, send: EamuseSend): Promise<any> => {
    const refid = $(data).str('ref_id');
    if (!refid) return send.deny();

    send.object(await getProfile(refid));
};

/**
 * Get/create the profile based on refid and format it
 * @param refid the profile refid
 * @param name if defined, create/update the profile with the given name
 */
export const getProfile = async (refid: string, name?: string) => {
    const profile = await utils.readProfile(refid);
    const rivals = await utils.readRivals(refid);
    const play = stats.view(await stats.readStats(refid, version), 3);

    if (name && name.length > 0) {
        profile.name = name;
        await utils.writeProfile(refid, profile);
    }

    // Get Score
    const scores = await getScores(refid);
    let clear_medal_sub = Array(GAME_MAX_MUSIC_ID).fill(0);

    let myBest = Array(20).fill(-1);
    const sortedPlayCount = new Map([...scores.playCount.entries()].sort((a, b) => b[1] - a[1]));
    let i = 0;
    for (const value of sortedPlayCount.keys()) {
        if (i >= 20) {
            break;
        }
        myBest[i] = value;
        i++;
    }

    let player: any = {
        base: {
            name: K.ITEM('str', profile.name),
            g_pm_id: K.ITEM('str', profile.friendId),
            staff: K.ITEM('s8', 0),
            is_conv: K.ITEM('s8', -1),
            my_best: K.ARRAY('s16', myBest),
            clear_medal: K.ARRAY('u16', scores.clear_medal),
            clear_medal_sub: K.ARRAY('u8', clear_medal_sub),
            active_fr_num: K.ITEM('u8', rivals.rivals.length),

            total_play_cnt: K.ITEM('s32', play.total),
            today_play_cnt: K.ITEM('s16', play.today),
            consecutive_days: K.ITEM('s16', play.consecutive),
            latest_music: K.ARRAY('s16', play.latest),
        },
        player_card: {
            best_music: K.ARRAY('s16', [-1, -1, -1]),     // filled below from the play counts
            is_open: K.ITEM('s8', 1),
        },
        netvs: {
            get_ojama: K.ARRAY('s32', [0, 0]),
            rank_point: K.ITEM('s32', 0),
            play_point: K.ITEM('s32', 0),
            record: K.ARRAY('s16', [0, 0, 0, 0, 0, 0]),
            rank: K.ITEM('u8', 0),
            dialog: [
                K.ITEM('str', 'dialog#0'),
                K.ITEM('str', 'dialog#1'),
                K.ITEM('str', 'dialog#2'),
                K.ITEM('str', 'dialog#3'),
                K.ITEM('str', 'dialog#4'),
                K.ITEM('str', 'dialog#5'),
            ],
            ojama_condition: K.ARRAY('s8', Array(74).fill(0)),
            set_ojama: K.ARRAY('s8', [0, 0, 0]),
            set_recommend: K.ARRAY('s8', [0, 0, 0]),
            jewelry: K.ARRAY('s8', Array(15).fill(0)),
        },
        hiscore: K.ITEM('bin', Buffer.from(scores.hiscore_array))
    };

    // Add version specific datas
    const params = await utils.readParams(refid, version);
    utils.addExtraData(player, params, extraData);

    // navigate: three slots, each saved from its own node
    player.navigate = [0, 1, 2].map(i => {
        const n = _.get(params, `params.navigate_${i}`, {});
        const v = (k: string) => (n[k] === undefined || n[k] === null) ? -1 : n[k];
        return {
            genre: K.ITEM('s8', v('genre')),
            image: K.ITEM('s8', v('image')),
            level: K.ITEM('s8', v('level')),
            ojama: K.ITEM('s8', v('ojama')),
            limit_num: K.ITEM('s16', v('limit_num')),
            button: K.ITEM('s8', v('button')),
            life: K.ITEM('s8', v('life')),
            progress: K.ITEM('s16', v('progress')),
        };
    });

    player.player_card.best_music = K.ARRAY('s16', myBest.slice(0, 3));

    return player;
}

/**
 * Handler for saving profile ans scores
 */
export const write = async (req: EamuseInfo, data: any, send: EamuseSend): Promise<any> => {
    const refid = $(data).attr()['ref_id'];
    if (!refid) return send.deny();

    // fantasia saves twice per credit; the save with is_not_gameover=1 only carries jubeat collabo
    // data and must not count the songs and the credit a second time.
    if ($(data).number('is_not_gameover', 0) == 1 || $(data).attr()['is_not_gameover'] == '1') {
        const profile = await utils.readProfile(refid);
        return send.object({ pref: K.ITEM('s8', -1), name: K.ITEM('str', profile.name) });
    }

    const params = await utils.readParams(refid, version);
    utils.getExtraData(data, params, extraData);
    $(data).elements('navigate').slice(0, 3).forEach((n, i) => {
        const slot: any = {};
        for (const k of ['genre', 'image', 'level', 'ojama', 'limit_num', 'button', 'life', 'progress']) {
            const v = n.number(k, NaN);
            if (!isNaN(v)) slot[k] = v;
        }
        params.params[`navigate_${i}`] = slot;
    });
    await utils.writeParams(refid, version, params);

    const scoresData = await utils.readScores(refid, version, true);

    for (const scoreData of $(data).elements('stage')) {
        const music = scoreData.number('no', -1);
        const sheet = {
            2: 0,
            0: 1,
            1: 2,
            3: 3,
        }[scoreData.number('sheet')];
        if (sheet === undefined || music < 0) continue;
        const clear_type = {
            1: 100,
            2: 200,
            3: 300,
            4: 400,     // easy clear
            5: 500,
            6: 600,
            7: 700,
            9: 800,
            10: 900,
            11: 1000,
            15: 1100,
        }[(scoreData.number('n_data') >> (sheet * 4)) & 0x000F];
        const score = scoreData.number('score', 0);

        const key = `${music}:${sheet}`;

        if (!scoresData.scores[key]) {
            scoresData.scores[key] = {
                score,
                cnt: 1,
                clear_type: clear_type || 0
            };
        } else {
            scoresData.scores[key] = {
                score: Math.max(score, scoresData.scores[key].score),
                cnt: scoresData.scores[key].cnt + 1,
                clear_type: Math.max(clear_type || 0, scoresData.scores[key].clear_type || 0)
            };
        }
    }

    await utils.writeScores(refid, version, scoresData);

    await stats.recordMusic(refid, version, $(data).elements('stage').filter(s => [0, 1, 2, 3].indexOf(s.number('sheet', -1)) >= 0).map(s => s.number('no', -1)));
    await stats.recordCredit(refid, version, params.params.chara);

    const profile = await utils.readProfile(refid);

    const card = (k: string, i: number, d: number) => { const v = _.get(params, `params.${k}`, d); return _.isArray(v) ? _.defaultTo(v[i], d) : v; };
    const result = {
        pref: K.ITEM('s8', -1),
        name: K.ITEM('str', profile.name),
        chara: K.ITEM('s16', _.defaultTo(params.params.chara, -1)),
        frame: K.ITEM('u8', card('frame', 0, 0)),
        base: K.ITEM('u8', card('base', 0, 0)),
        seal_1: K.ITEM('u8', card('seal', 0, 0)),
        seal_2: K.ITEM('u8', card('seal', 1, 0)),
        title_1: K.ITEM('u8', card('title', 0, 0)),
        title_2: K.ITEM('u8', card('title', 1, 1)),
        recommend_1: K.ITEM('s16', -1),
        recommend_2: K.ITEM('s16', -1),
        recommend_3: K.ITEM('s16', -1),
        message: K.ITEM('str', ''),
    }

    send.object(result);
};

/**
 * Handler for sending rivals
 */
export const friend = async (req: EamuseInfo, data: any, send: EamuseSend): Promise<any> => {
    const refid = $(data).attr()['ref_id'];
    if (!refid) return send.deny();
    const rivals = await utils.readRivals(refid);
    let result = {
        friend: []
    }

    for (const rival of rivals.rivals.slice(0, 2)) {
        const profile = await utils.readProfile(rival);
        const params = await utils.readParams(rival, version);

        const scores = await getScores(rival, true);

        result.friend.push({
            open: K.ITEM('s8', 1),
            g_pm_id: K.ITEM('str', profile.friendId),
            name: K.ITEM('str', profile.name),
            chara: K.ITEM('s16', _.defaultTo(params.params.chara, -1)),
            clear_medal: K.ARRAY('u16', scores.clear_medal),
            hiscore: K.ITEM('bin', Buffer.from(scores.hiscore_array))
        });
    }

    send.object(result);
}

/**
 * Read the user scores and format them
 * @param refid ID of the user
 */
const getScores = async (refid: string, forFriend: boolean = false) => {
    let hiscore_array = Array(Math.floor((((GAME_MAX_MUSIC_ID * 4) * 17) + 7) / 8)).fill(0);
    let clear_medal = Array(GAME_MAX_MUSIC_ID).fill(0);

    // a rival's records of this version only (score sharing applies to the player's own records)
    const scoresData = await utils.readScores(refid, version, forFriend);
    const playCount = new Map();
    for (const key in scoresData.scores) {
        const keyData = key.split(':');
        const score = scoresData.scores[key];
        const music = parseInt(keyData[0], 10);
        const sheet = parseInt(keyData[1], 10);

        if (music < 0 || music >= GAME_MAX_MUSIC_ID) {
            continue;
        }
        if ([0, 1, 2, 3].indexOf(sheet) == -1) {
            continue;
        }

        const medal = {
            100: 1,
            200: 2,
            300: 3,
            400: 5,
            500: 5,
            600: 6,
            700: 7,
            800: 9,
            900: 10,
            1000: 11,
            1100: 15,
            1200: 5,    // High Cheers' LONG POP off clear, shown as a clear like the EASY clear
        }[score.clear_type] || 0;
        clear_medal[music] = clear_medal[music] | (medal << (sheet * 4));

        const hiscore_index = (music * 4) + sheet;
        const hiscore_byte_pos = Math.floor((hiscore_index * 17) / 8);
        const hiscore_bit_pos = ((hiscore_index * 17) % 8);
        const hiscore_value = score.score << hiscore_bit_pos;
        hiscore_array[hiscore_byte_pos] = hiscore_array[hiscore_byte_pos] | (hiscore_value & 0xFF);
        hiscore_array[hiscore_byte_pos + 1] = hiscore_array[hiscore_byte_pos + 1] | ((hiscore_value >> 8) & 0xFF);
        hiscore_array[hiscore_byte_pos + 2] = hiscore_array[hiscore_byte_pos + 2] | ((hiscore_value >> 16) & 0xFF);

        playCount.set(music, (playCount.get(music) || 0) + score.cnt);
    }

    return {
        hiscore_array,
        clear_medal,
        playCount
    }
}

//////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

const version: string = 'v20';
const GAME_MAX_MUSIC_ID = 1150;

const extraData: ExtraData = {
    mode: { type: 'u8', path: 'base', pathSrc: '', default: 0 },
    button: { type: 's8', path: 'base', pathSrc: '', default: 0 },
    last_play_flag: { type: 's8', path: 'base', pathSrc: '', default: -1 },
    medal_and_friend: { type: 'u8', path: 'base', pathSrc: '', default: 0 },
    category: { type: 's8', path: 'base', pathSrc: '', default: -1 },
    sub_category: { type: 's8', path: 'base', pathSrc: '', default: -1 },
    chara: { type: 's16', path: 'base', pathSrc: '', default: -1 },
    chara_category: { type: 's8', path: 'base', pathSrc: '', default: -1 },
    collabo: { type: 'u8', path: 'base', pathSrc: '', default: 255 },
    sheet: { type: 'u8', path: 'base', pathSrc: '', default: 0 },
    tutorial: { type: 's8', path: 'base', pathSrc: '', default: 0 },
    music_open_pt: { type: 's32', path: 'base', pathSrc: '', default: 0 },
    option: { type: 's32', path: 'base', pathSrc: '', default: 0 },
    music: { type: 's16', path: 'base', pathSrc: '', default: -1 },
    ep: { type: 'u16', path: 'base', pathSrc: '', default: 0 },
    sp_color_flg: { type: 's32', path: 'base', pathSrc: '', default: [0, 0], isArray: true },
    read_news: { type: 's32', path: 'base', pathSrc: '', default: 0 },
    consecutive_days_coupon: { type: 's16', path: 'base', pathSrc: '', default: 0 },

    title: { type: 'u8', path: 'player_card', pathSrc: '', default: [0, 1], isArray: true },
    frame: { type: 'u8', path: 'player_card', pathSrc: '', default: 0 },
    base: { type: 'u8', path: 'player_card', pathSrc: '', default: 0 },
    seal: { type: 'u8', path: 'player_card', pathSrc: '', default: [0, 0], isArray: true },
    get_title: { type: 's32', path: 'player_card', pathSrc: '', default: [0, 0, 0, 0], isArray: true },
    get_frame: { type: 's32', path: 'player_card', pathSrc: '', default: 0 },
    get_base: { type: 's32', path: 'player_card', pathSrc: '', default: 0 },
    get_seal: { type: 's32', path: 'player_card', pathSrc: '', default: [0, 0], isArray: true },

    get_title_ex: { type: 's32', path: 'player_card_ex', default: 0 },
    get_frame_ex: { type: 's32', path: 'player_card_ex', default: 0 },
    get_base_ex: { type: 's32', path: 'player_card_ex', default: 0 },
    get_seal_ex: { type: 's32', path: 'player_card_ex', default: 0 },

    sp: { type: 's32', path: 'sp_data', default: 0 },

    reflec: { type: 's8', path: 'reflec_data', default: [0, 0], isArray: true },
}