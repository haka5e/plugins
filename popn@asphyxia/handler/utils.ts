import { Achievements } from "../models/achievements";
import { Profile, Scores, ExtraData, Params, Rivals } from "../models/common";

const CURRENT_DATA_VERSION = 2;

export const addExtraData = (player: any, params: Params, extraData: ExtraData) => {
    for (const field in extraData) {
        const fieldName = field.replace(/(__\d*)/, '');

        const fieldMetaData = extraData[field];
        if (fieldMetaData.isArray) {
            _.set(
                player,
                `${fieldMetaData.path}.${fieldName}`,
                K.ARRAY(
                    fieldMetaData.type as any,
                    _.get(params, `params.${field}`, fieldMetaData.default)
                )
            );
        } else {
            _.set(
                player,
                `${fieldMetaData.path}.${fieldName}`,
                K.ITEM(
                    fieldMetaData.type as any,
                    _.get(params, `params.${field}`, fieldMetaData.default)
                )
            );
        }
    }
}

export const getExtraData = (data: any, params: Params, extraData: ExtraData) => {
    for (const field in extraData) {
        const fieldName = field.replace(/(__\d*)/, '');
        const fieldMetaData = extraData[field];

        let path = fieldMetaData.path;
        if (fieldMetaData.pathSrc != undefined) {
            path = fieldMetaData.pathSrc;
        }
        if (path.length > 0) {
            path += '.';
        }

        let value = _.get(data, path + fieldName + '.@content');
        // a field the game did not send keeps its saved value (e.g. Walker progress while the Zoo runs)
        if (value === undefined || value === null) {
            continue;
        }

        if (_.isArray(value) && value.length == 1) {
            value = value[0];
        }

        _.set(params, `params.${field}`, value);
    }
}

/**
 * Runs `job` once every earlier job with the same key has finished. Saving reads a whole document and writes it
 * back; the game (write_music, player.write) and the WebUI option pages change a card's documents through this,
 * so one does not write back a copy that misses what the other just saved. A job must not wait for its own key.
 */
const locks = new Map<string, Promise<void>>();
export const withLock = <T>(key: string, job: () => Promise<T>): Promise<T> => {
    const result = (locks.get(key) || Promise.resolve()).then(job);
    const tail = result.then(() => { }, () => { });
    locks.set(key, tail);
    tail.then(() => { if (locks.get(key) === tail) locks.delete(key); });
    return result;
}

export const readProfile = async (refid: string): Promise<Profile> => {
    let profile = await DB.FindOne<Profile>(refid, { collection: 'profile' });
    if (profile !== undefined && profile !== null) {
        if(profile.dataVersion !== CURRENT_DATA_VERSION) {
            profile = await doConvert(profile);
        }
        if(profile.friendId == undefined || profile.friendId == null) {
            profile.friendId = await generateFriendId();
            await writeProfile(refid, profile);
        }
    }
    return profile || { collection: 'profile', name: 'ゲスト', friendId: await generateFriendId(), dataVersion: CURRENT_DATA_VERSION };
}

const generateFriendId = async (): Promise<string> => {
    let friendId;
    let check = null;
    do {
        friendId = "";
        for (let i = 0; i < 12; i++) {
            friendId += Math.floor(Math.random() * 10);
        }
        check = await DB.FindOne<Profile>(null, { collection: 'profile', friendId });
    } while(check != undefined && check != null);
    return friendId;
}

export const writeProfile = async (refid: string, profile: Profile) => {
    await DB.Upsert<Profile>(refid, { collection: 'profile' }, profile);
}

export const readRivals = async (refid: string): Promise<Rivals> => {
    const rivals = await DB.FindOne<Rivals>(refid, { collection: 'rivals' });
    return rivals || { collection: 'rivals', rivals: [] };
}

export const readParams = async (refid: string, version: string): Promise<Params> => {
    const params = await DB.FindOne<Params>(refid, { collection: 'params', version });
    return params || { collection: 'params', version, params: {} };
}

export const hasVersionData = async (refid: string, version: string): Promise<boolean> => {
    const params = await DB.FindOne<Params>(refid, { collection: 'params', version });
    if (params !== undefined && params !== null) return true;

    const achievements = await DB.FindOne<Achievements>(refid, { collection: 'achievements', version });
    if (achievements !== undefined && achievements !== null) return true;

    const scores = await DB.FindOne<Scores>(refid, { collection: 'scores', version });
    return scores !== undefined && scores !== null;
}

export const writeParams = async (refid: string, version: string, params: Params) => {
    await DB.Upsert<Params>(refid, { collection: 'params', version }, params);
}

export const readScores = async (refid: string, version: string, forceVersion: boolean = false): Promise<Scores> => {
    if (forceVersion || !U.GetConfig("enable_score_sharing")) {
        const score = await DB.FindOne<Scores>(refid, { collection: 'scores', version });
        return score || { collection: 'scores', version, scores: {} };
    } else {
        const scores = await DB.Find<Scores>(refid, { collection: 'scores' });
        scores.sort((left, right) => String(left.version || '').localeCompare(String(right.version || '')));
        return mergeScoreDocuments(version, scores);
    }
}

/**
 * Clear medals kept as 100-1200 (1-12 x 100, the High Cheers numbers). The numbers are in order of how good the
 * medal is, except 1200: High Cheers' clear with LONG POP off (official guide, "clear medal"; music select picture
 * meda_l), a special clear like the EASY gauge clear (400). It ranks between that and the plain clear (500).
 */
export const clearRank = (clearType: any): number => Number(clearType) == 1200 ? 450 : Number(clearType) || 0;
/** The better of two clear medals. */
export const betterClear = (a: any, b: any): number => clearRank(a) >= clearRank(b) ? Number(a) || 0 : Number(b) || 0;

const normalizeClearType = (score: any): number => {
    const raw = Math.max(Number(score?.clearmedal) || 0, Number(score?.clear_type) || 0);
    if (raw >= 100) return raw;
    if (raw <= 1) return 100;
    return Math.min(raw, 12) * 100;
}

const mergeScoreEntry = (current: any, incoming: any) => {
    const normalizedIncoming = {
        ..._.cloneDeep(incoming),
        score: Number(incoming?.score) || 0,
        cnt: Number(incoming?.cnt) || 0,
        clear_type: normalizeClearType(incoming),
    };
    if (!current) return normalizedIncoming;

    const best = normalizedIncoming.score >= Number(current.score || 0)
        ? normalizedIncoming : current;
    const options = normalizedIncoming.options !== undefined
        ? _.cloneDeep(normalizedIncoming.options) : _.cloneDeep(current.options);
    const merged = {
        ..._.cloneDeep(best),
        score: Math.max(Number(current.score) || 0, normalizedIncoming.score),
        cnt: (Number(current.cnt) || 0) + normalizedIncoming.cnt,
        clear_type: betterClear(normalizeClearType(current), normalizedIncoming.clear_type),
    };
    if (options !== undefined) merged.options = options;
    return merged;
}

export const mergeScoreDocuments = (version: string, documents: Scores[]): Scores => {
    const result: Scores = { collection: 'scores', version, scores: {} };
    for (const document of documents) {
        for (const key in document?.scores || {}) {
            result.scores[key] = mergeScoreEntry(result.scores[key], document.scores[key]);
        }
    }
    return result;
}

export const writeScores = async (refid: string, version: string, scores: Scores) => {
    await DB.Upsert<Scores>(refid, { collection: 'scores', version }, scores);
}

export const readAchievements = async (refid: string, version: string, defaultValue: Achievements): Promise<Achievements> => {
    const achievements = await DB.FindOne<Achievements>(refid, { collection: 'achievements', version });
    // a copy: the default object is shared by every card, writes change what they get
    return achievements || _.cloneDeep(defaultValue);
}

export const writeAchievements = async (refid: string, version: string, achievements: Achievements) => {
    await DB.Upsert<Achievements>(refid, { collection: 'achievements', version }, achievements);
}

const doConvert = async (profile: ProfileDoc<any>): Promise<ProfileDoc<Profile>> => {
    let achievements = [];

    // charas
    if (profile.charas !== undefined) {
        for (let version in profile.charas) {
            achievements[version] = { collection: 'achievements', version, charas: profile.charas[version] };
        }
    }

    // stamps
    if (profile.stamps !== undefined) {
        for (let version in profile.stamps) {
            if (achievements[version] === undefined) {
                achievements[version] = { collection: 'achievements', version, stamps: profile.stamps[version] };
            } else {
                achievements[version].stamps = profile.stamps[version]
            }
        }
    }

    // medals
    if (profile.medals !== undefined) {
        for (let version in profile.medals) {
            if (achievements[version] === undefined) {
                achievements[version] = { collection: 'achievements', version, medals: profile.medals[version] };
            } else {
                achievements[version].medals = profile.medals[version]
            }
        }
    }

    // items
    if (profile.items !== undefined) {
        for (let version in profile.items) {
            if (achievements[version] === undefined) {
                achievements[version] = { collection: 'achievements', version, items: profile.items[version] };
            } else {
                achievements[version].items = profile.items[version]
            }
        }
    }

    // Write achievements
    for (let version in achievements) {
        const nbAchievements = await DB.Count<Achievements>(profile.__refid, { collection: 'achievements', version });
        if (nbAchievements == 0) {
            await DB.Insert<Achievements>(profile.__refid, achievements[version]);
        }
    }

    // Write extras/params
    if (profile.extras !== undefined) {
        for (let version in profile.extras) {
            const nbParams = await DB.Count<Params>(profile.__refid, { collection: 'params', version });
            if (nbParams == 0) {
                let params: Params = { collection: 'params', version, params: profile.extras[version] };

                // stamps
                if (profile.stamps !== undefined && profile.stamps[version] !== undefined) {
                    const key = Object.keys(profile.stamps[version])[0];
                    params.params.stamp_id = key;
                    params.params.cnt = profile.stamps[version][key];
                }

                await DB.Insert<Params>(profile.__refid, params);
            }
        }
    }

    const oldScores = await DB.Find<any>(profile.__refid, { collection: 'scores' });
    const legacyScores = oldScores.filter((score: any) => !score.version);
    const scoresByVersion: { [version: string]: Scores[] } = {};
    for (const oldScore of oldScores.filter((score: any) => score.version)) {
        const version = String(oldScore.version);
        (scoresByVersion[version] ||= []).push(oldScore);
    }
    for (const version in scoresByVersion) {
        if (version == 'v25' && legacyScores.length) continue;
        const merged = mergeScoreDocuments(version, scoresByVersion[version]);
        await DB.Upsert<Scores>(profile.__refid, { collection: 'scores', version }, merged);
    }
    if (legacyScores.length) {
        const existing = await DB.FindOne<Scores>(profile.__refid, { collection: 'scores', version: 'v25' });
        if (!(existing as any)?.legacyMigrationComplete) {
            const merged = mergeScoreDocuments('v25', [
                existing || { collection: 'scores', version: 'v25', scores: {} },
                ...legacyScores,
            ]);
            (merged as any).legacyMigrationComplete = true;
            await DB.Upsert<Scores>(profile.__refid, { collection: 'scores', version: 'v25' }, merged);
        }
        await DB.Remove(profile.__refid, { collection: 'scores', version: { $exists: false } });
    }

    const convertedProfile: Profile = {
        collection: 'profile',
        name: profile.name,
        friendId: profile.friendId || await generateFriendId(),
        dataVersion: 2,
    };
    const newProfile = await (await DB.Upsert<Profile>(profile.__refid, { collection: 'profile' }, convertedProfile)).docs[0];

    return newProfile;
}
