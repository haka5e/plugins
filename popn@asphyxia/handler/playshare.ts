/**
 * PLAY SHARE (High Cheers): result cards for the WebUI profile page.
 *
 * How the game does it (popn.dll M39 2026041500):
 *   - The result screen has a PLAY SHARE button (layout result_t_j, /btn_share_usr, button id 2 of
 *     CResultOptionPanel). It is shown only when player.read answered eaappli/relation = 1
 *     (stored by FUN_1800a4260, tested by FUN_1800a4c90).
 *   - Pressing it sends nothing. CStageResultScene sets a flag (+0x129d1) and passes it to the score
 *     save when the screen ends: it arrives as player.write_music/is_image_store = 1.
 *   - The same relation value also changes the favorite marks of the net battle result screens to
 *     their e-amusement app variants (CStageNetResultScene), hence the `play_share` setting.
 *
 *   - player.write_course also has an is_image_store field, but High Cheers has no course mode: only
 *     its debug scenes (CDebugCourseCheckScene, the network test scene) send write_course.
 *
 * Every High Cheers result is written to play_share/latest.json; a result sent with is_image_store
 * is also kept in play_share/shared/, which the profile page draws as downloadable cards
 * (webui/profile_page.pug, "Play Share Gallery") with the pictures the WebUI Asset Update prepared.
 */

// Node built-ins, declared here because the developer mode (--dev) type-checks plugins without Node's
// type definitions. The declarations are local to this file.
declare const require: any;
declare const process: any;
const fs = require('fs');
const path = require('path');
import * as utils from "./utils";
import { extractIfsTextures, extractIfsTexturesFromBuffer, forEachIfsEntryAsync, yieldToServer } from './ifs_texture';
import { findCharacterIfs } from './webui';

// ---- card pictures ------------------------------------------------------------------------------------------
// Prepared once by the WebUI "Asset Update" (preparePictures below), from the Game Data Directory, into
// webui/asset/playshare/:
//   result/  the result screen parts (system29/result_j.ifs)
//   bg/      bg_wide.png, bg_wide_extra.png (system29/gmbg_29.ifs)
//   kc/      the song banners, <music>.png (system/kc_jka.ifs, kc_jka_diff.ifs: kc_<music>.ifs inside)
//   ha/      the result screen characters, <folder>.png (system/ha_chara_*_jka*.ifs: ha_<folder>.ifs inside)
//   font/    wkmrgoth.ttf, the game's narrow gothic (plain_data/sys)
//   option/  the option screen's icons, base_op_*.png and the value pictures icon_*.png (system29/option_t_j.ifs),
//            used by the WebUI play options pages
//   pose/    for characters whose result picture is made of parts: <folder>-goo.png / -mis.png, the play
//            animation of the character's own archive (goo_ = a good play, mis_ = a miss)
// Pictures are kept per character folder: many character numbers (colour variants) share one folder.
// Saving a score and opening the gallery only look these files up: nothing is taken out of the game data then.
const cardRoot = (): string => path.resolve('plugins', 'popn@asphyxia', 'webui', 'asset', 'playshare');

const removeTree = (target: string): void => {
    if (!fs.existsSync(target)) return;
    for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
        const child = path.join(target, entry.name);
        if (entry.isDirectory()) removeTree(child); else fs.unlinkSync(child);
    }
    fs.rmdirSync(target);
};

const largestPng = (files: string[]): string | undefined =>
    files.filter((file) => file.toLowerCase().endsWith('.png'))
        .sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)[0];

/** Whether the result screen parts are there (the gallery draws a plainer card without them). */
const hasParts = (): boolean =>
    fs.existsSync(path.join(cardRoot(), 'result', 'base_cl.png')) && fs.existsSync(path.join(cardRoot(), 'bg', 'bg_wide.png'));

const existing = (relative: string): string => fs.existsSync(path.join(cardRoot(), '..', relative)) ? relative : '';

/** Character number -> folder, from the WebUI asset update's catalog/character.json (read again when it changes). */
let folders: { stamp: number, map: Map<number, string> } | undefined;
const characterFolder = (id: number): string => {
    const file = path.resolve('plugins', 'popn@asphyxia', 'webui', 'asset', 'catalog', 'character.json');
    try {
        const stamp = fs.statSync(file).mtimeMs;
        if (!folders || folders.stamp !== stamp) {
            const map = new Map<number, string>();
            for (const entry of JSON.parse(String(fs.readFileSync(file, 'utf8')))) {
                if (entry && /^[\w-]+$/.test(String(entry.folder || ''))) map.set(Number(entry.id), String(entry.folder));
            }
            folders = { stamp, map };
        }
        return folders.map.get(id) || '';
    } catch (e) {
        return '';
    }
};

/** Adds the prepared pictures a card needs (`parts`, `bannerImage`, `characterImage`). Never throws. */
const withPictures = (result: any): any => {
    try {
        const music = Number(result.music), folder = characterFolder(Number(result.characterId));
        const cleared = Math.round(Number(result.clearType || 0) / 100) >= 5;
        return {
            ...result,
            parts: hasParts(),
            bannerImage: existing(`playshare/kc/${music}.png`),
            characterImage: folder
                ? existing(`playshare/ha/${folder}.png`) || existing(`playshare/pose/${folder}-${cleared ? 'goo' : 'mis'}.png`)
                : '',
        };
    } catch (error) {
        return { ...result, parts: false };
    }
};

/**
 * WebUI Asset Update: takes every picture a card can need out of the game data, once.
 * `characters` is the character catalog (id, folder). Returns how many songs and characters got a picture.
 */
export const preparePictures = async (gameRoot: string, characters: { id: number, folder?: string }[], log: (message: string) => void): Promise<{ songs: number, characters: number }> => {
    const tex = path.join(path.resolve(gameRoot), 'plain_data', 'tex');
    const root = cardRoot();
    const done = { songs: 0, characters: 0 };
    if (!fs.existsSync(tex)) {
        log('PLAY SHARE: plain_data\\tex not found in the Game Data Directory; card pictures skipped.');
        return done;
    }
    fs.mkdirSync(root, { recursive: true });
    // left over by an update the server was stopped in
    for (const name of fs.readdirSync(root)) {
        if (/^_work-\d+$|^(ha|pose)\.new$/.test(name)) { try { removeTree(path.join(root, name)); } catch (e) { } }
    }
    const temporary = path.join(root, `_work-${process.pid}`);
    // the character pictures take minutes: they are made next to the ones in use and swapped in at the end, so
    // the gallery keeps its pictures meanwhile and a failed update leaves the old ones
    const staged = { ha: path.join(root, 'ha.new'), pose: path.join(root, 'pose.new') };
    const fresh = () => { removeTree(temporary); fs.mkdirSync(temporary, { recursive: true }); };
    const keep = (files: string[], output: string): boolean => {
        const picture = largestPng(files);
        if (!picture) return false;
        fs.mkdirSync(path.dirname(output), { recursive: true });
        fs.copyFileSync(picture, output);
        return true;
    };
    try {
        // result screen parts and the play backgrounds
        log('PLAY SHARE: result screen parts (result_j.ifs, gmbg_29.ifs)');
        fresh();
        extractIfsTextures(path.join(tex, 'system29', 'result_j.ifs'), temporary);
        removeTree(path.join(root, 'result'));
        fs.renameSync(path.join(temporary, 'result_j_ifs'), path.join(root, 'result'));
        fresh();
        extractIfsTextures(path.join(tex, 'system29', 'gmbg_29.ifs'), temporary);
        fs.mkdirSync(path.join(root, 'bg'), { recursive: true });
        for (const name of ['bg_wide', 'bg_wide_extra']) {
            fs.copyFileSync(path.join(temporary, 'gmbg_29_ifs', `${name}.png`), path.join(root, 'bg', `${name}.png`));
        }

        // the narrow gothic of the date, name and timing line (plain_data/sys/wkmrgoth.ttf)
        const font = path.join(path.resolve(gameRoot), 'plain_data', 'sys', 'wkmrgoth.ttf');
        if (fs.existsSync(font)) {
            fs.mkdirSync(path.join(root, 'font'), { recursive: true });
            fs.copyFileSync(font, path.join(root, 'font', 'wkmrgoth.ttf'));
        } else {
            log('PLAY SHARE: plain_data\\sys\\wkmrgoth.ttf not found; the card uses a system font for the date and timing.');
        }

        // option screen icons for the WebUI play options pages
        const optionArchive = path.join(tex, 'system29', 'option_t_j.ifs');
        if (fs.existsSync(optionArchive)) {
            fresh();
            extractIfsTextures(optionArchive, temporary);
            removeTree(path.join(root, 'option'));
            fs.mkdirSync(path.join(root, 'option'), { recursive: true });
            const extracted = path.join(temporary, 'option_t_j_ifs');
            for (const name of fs.readdirSync(extracted)) {
                if (/^(base_op_|icon_)[\w]+\.png$/.test(name)) fs.copyFileSync(path.join(extracted, name), path.join(root, 'option', name));
            }
        }

        // song banners: kc_jka_diff.ifs (updated ones) first, then kc_jka.ifs for the rest
        const banners = new Set<number>();
        for (const archive of ['kc_jka_diff.ifs', 'kc_jka.ifs']) {
            const source = path.join(tex, 'system', archive);
            if (!fs.existsSync(source)) continue;
            log(`PLAY SHARE: song banners (${archive})`);
            await forEachIfsEntryAsync(source, (name) => {
                const match = /^kc_(\d{4})\.ifs$/.exec(name);
                return !!match && !banners.has(Number(match[1]));
            }, (name, data) => {
                const music = Number(name.slice(3, 7));
                fresh();
                try {
                    if (keep(extractIfsTexturesFromBuffer(data, `kc_${music}`, temporary), path.join(root, 'kc', `${music}.png`))) banners.add(music);
                } catch (e) { /* not a plain IFS (some _diff entries): the base archive has it */ }
            });
        }
        done.songs = banners.size;

        // result screen characters, per folder: one picture (older characters), or else the play animation
        const wanted = new Set(characters.map((character) => String(character.folder || '')).filter((folder) => /^[\w-]+$/.test(folder)));
        const pictured = new Set<string>();
        const parts = new Set<string>();
        for (const archive of ['ha_chara_29_jka_diff.ifs', 'ha_chara_29_jka.ifs', 'ha_chara_23_jka.ifs']) {
            const source = path.join(tex, 'system', archive);
            if (!fs.existsSync(source)) continue;
            log(`PLAY SHARE: result characters (${archive})`);
            const folderOf = (name: string) => /^ha_[\w-]+\.ifs$/.test(name) ? name.slice(3, -4) : '';
            await forEachIfsEntryAsync(source, (name) => {
                const folder = folderOf(name);
                return wanted.has(folder) && !pictured.has(folder) && !parts.has(folder);
            }, (name, data) => {
                const folder = folderOf(name);
                fresh();
                let files: string[] = [];
                try { files = extractIfsTexturesFromBuffer(data, name.slice(0, -4), temporary); } catch (e) { return; }
                // a picture split into parts (more than 4 files) is not usable as one
                if (files.length > 4) { parts.add(folder); return; }
                if (keep(files, path.join(staged.ha, `${folder}.png`))) pictured.add(folder);
            });
        }
        const poses = [...parts].filter((folder) => !pictured.has(folder));
        log(`PLAY SHARE: play animation pictures for ${poses.length} character folder(s)`);
        for (const folder of poses) {
            await yieldToServer();
            const source = findCharacterIfs(path.resolve(gameRoot), folder);
            if (!source) continue;
            fresh();
            let files: string[] = [];
            try { files = extractIfsTextures(source, temporary); } catch (e) { continue; }
            let any = false;
            for (const pose of ['goo', 'mis']) {
                const picture = files.find((file) => path.basename(file).toLowerCase() === `${pose}_00.png`)
                    || files.find((file) => path.basename(file).toLowerCase() === 'neu_00.png');
                if (!picture) continue;
                fs.mkdirSync(staged.pose, { recursive: true });
                fs.copyFileSync(picture, path.join(staged.pose, `${folder}-${pose}.png`));
                any = true;
            }
            if (any) pictured.add(folder);
        }
        for (const name of ['ha', 'pose'] as const) {
            removeTree(path.join(root, name));
            if (fs.existsSync(staged[name])) fs.renameSync(staged[name], path.join(root, name));
        }
        done.characters = pictured.size;
        log(`PLAY SHARE: ${done.songs} song banners, ${done.characters} character folders ready.`);
    } catch (error) {
        log(`ERROR PLAY SHARE pictures: ${String(error)}`);
    } finally {
        for (const leftover of [temporary, staged.ha, staged.pose]) { try { removeTree(leftover); } catch (e) { } }
    }
    return done;
};

const PLAY_SHARE_VERSION = 1;
const MAX_FILE_BYTES = 1024 * 1024;
// every card is a 1200x800 canvas (about 3.8 MB in the browser): the gallery shows a few per page
const DEFAULT_PER_PAGE = 6;
const MAX_PER_PAGE = 24;
const SHARE_ID = /^share-[\w.-]+$/;

const getRoot = (): string => path.resolve('plugins', 'popn@asphyxia', 'play_share');

/** The PLAY SHARE button: what player.read sends as eaappli/relation (-1 hides the button). */
export const relation = (version: string): number =>
    version == 'v29' && U.GetConfig('play_share') ? 1 : -1;

const writeFileAtomically = (destination: string, data: any): void => {
    const staging = path.join(path.dirname(destination), `.${path.basename(destination)}-${process.pid}-${Date.now()}.tmp`);
    fs.writeFileSync(staging, data);
    fs.renameSync(staging, destination);
};

/**
 * Called after a High Cheers score is saved. `imageStore` is the request's is_image_store: the player
 * pressed PLAY SHARE on this result. Never throws: the share card is optional.
 */
export const recordResult = async (
    refid: string,
    music: number,
    sheet: number,
    clearType: number | undefined,
    score: number,
    previousBest: number,
    options: { [name: string]: number },
    detail: { [name: string]: any },
    imageStore: boolean,
): Promise<void> => {
    try {
        const [profile, params] = await Promise.all([
            utils.readProfile(refid),
            utils.readParams(refid, 'v29'),
        ]);
        const now = Date.now();
        const playedAt = Number(detail.play_date) > 0
            ? Number(detail.play_date) : Math.floor(now / 1000);
        const result = {
            version: PLAY_SHARE_VERSION,
            refid,
            preparedAt: now,
            playedAt,
            playerName: String(profile.name || ''),
            // the character of this play; params.chara is only updated by the player.write at the end
            characterId: Number(detail.chara_num ?? params.params.chara ?? 0),
            music,
            sheet,
            clearType: Number(clearType || 0),
            clearRank: Number(detail.clear_rank || 0),
            score,
            previousBest,
            scoreDelta: Math.max(0, score - previousBest),
            newRecord: previousBest <= 0 || score > previousBest,
            cool: Number(detail.cool || 0),
            great: Number(detail.great || 0),
            good: Number(detail.good || 0),
            bad: Number(detail.bad || 0),
            combo: Number(detail.combo || 0),
            fast: Number(detail.fast || 0),
            slow: Number(detail.slow || 0),
            gauge: Number(detail.gauge || 0),
            gaugeType: Number(detail.gauge_type || 0),
            exGaugeLevel: Number(detail.ex_gauge_lv || 0),
            superExtra: Number(detail.is_super_extra || 0),
            stage: Number(detail.stage || 0),
            mode: Number(detail.mode || 0),
            options,
        };
        // pictures are not looked up here: the gallery adds the prepared ones (see preparePictures)
        save(result, imageStore, `${refid}-${music}-${sheet}`);
    } catch (error) {
        console.warn(`[popn] Could not save the PLAY SHARE result: ${String(error)}`);
    }
};

/** latest.json always; the gallery (shared/) when the player pressed PLAY SHARE. */
const save = (result: { preparedAt: number }, imageStore: boolean, name: string): void => {
    const contents = JSON.stringify(result, null, 2);
    const root = getRoot();
    fs.mkdirSync(root, { recursive: true });
    writeFileAtomically(path.join(root, 'latest.json'), contents);
    if (imageStore) {
        const shared = path.join(root, 'shared');
        fs.mkdirSync(shared, { recursive: true });
        const stamp = new Date(result.preparedAt).toISOString().replace(/[-:TZ.]/g, '');
        writeFileAtomically(path.join(shared, `share-${stamp}-${name}.json`), contents);
    }
};

/** The shared results of one profile, newest first. */
const sharesOf = (refid: string): any[] => {
    const sharedRoot = path.join(getRoot(), 'shared');
    if (!refid || !fs.existsSync(sharedRoot)) return [];
    const results: any[] = [];
    for (const entry of fs.readdirSync(sharedRoot, { withFileTypes: true })) {
        if (!entry.isFile() || !entry.name.endsWith('.json') || !SHARE_ID.test(entry.name.slice(0, -5))) continue;
        const file = path.join(sharedRoot, entry.name);
        try {
            const stat = fs.statSync(file);
            if (stat.size <= 0 || stat.size > MAX_FILE_BYTES) continue;
            const result = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (result && result.version === PLAY_SHARE_VERSION && result.refid === refid) {
                results.push({ ...result, id: entry.name.slice(0, -5), sharedAt: stat.mtimeMs });
            }
        } catch (e) { /* Ignore incomplete or manually damaged gallery entries. */ }
    }
    return results.sort((a, b) => Number(b.sharedAt || 0) - Number(a.sharedAt || 0));
};

/** WebUI: one page of a profile's shared results (`page` from 1), with the total. */
export const listShares = async (data: any, send?: WebUISend) => {
    const refid = String(data?.refid || '').trim();
    const perPage = Math.max(1, Math.min(MAX_PER_PAGE, Math.round(Number(data?.perPage)) || DEFAULT_PER_PAGE));
    const all = sharesOf(refid);
    const pages = Math.max(1, Math.ceil(all.length / perPage));
    const page = Math.max(1, Math.min(pages, Math.round(Number(data?.page)) || 1));
    return send?.json({ items: all.slice((page - 1) * perPage, page * perPage).map(withPictures), total: all.length, page, pages, perPage });
};

/** WebUI: delete one shared result of a profile (`id` as listed). */
export const deleteShare = async (data: any, send?: WebUISend) => {
    const refid = String(data?.refid || '').trim();
    const id = String(data?.id || '');
    if (!refid || !SHARE_ID.test(id)) return send?.json({ ok: false });
    const file = path.join(getRoot(), 'shared', `${id}.json`);
    try {
        const result = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (!result || result.refid !== refid) return send?.json({ ok: false });
        fs.unlinkSync(file);
        return send?.json({ ok: true });
    } catch (e) {
        return send?.json({ ok: false });
    }
};
