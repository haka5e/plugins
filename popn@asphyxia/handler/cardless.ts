/**
 * Cardless login (High Cheers): the cabinet shows a 2D code instead of waiting for a card.
 *
 * The game asks `sppass.open` for a token and an URL, draws the URL as a 2D code and then asks
 * `sppass.lookup` every few seconds. As soon as the answer carries a card id, the game goes on exactly
 * as if that card had been touched (cardmng.inquire, PIN, ...). `sppass.close` ends the session.
 *
 * On the official network the code is read by the e-amusement app. Here the URL points at this
 * plugin's WebUI page (webui/cardless.pug): a phone on the same network opens it with its camera
 * and picks a profile; the card registered to that profile is what the game gets.
 *
 * What the game reads (popn.dll M39 2026041500):
 *   open   -> token str (required), expire_datetime str (required), url str (required), interval s32 (seconds)
 *   lookup -> url str (required), interval s32, card_type str (decimal), card_id str (16 hex digits)
 *   requests carry the attributes fnc, srcid, model, and token for lookup / close
 */

// Node built-ins, declared here because the developer mode (--dev) type-checks plugins without Node's
// type definitions. The declarations are local to this file.
declare const require: any;
declare const process: any;
declare const Buffer: any;
declare const URLSearchParams: any;
const fs = require('fs');
const path = require('path');
const os = require('os');
const nodeCrypto = require('crypto');
const http = require('http');

interface Session {
    token: string,
    created: number,
    refid?: string,
    cardId?: string,
    cardType?: string,
}

const SESSION_MS = 10 * 60 * 1000;
const POLL_SECONDS = 2;
const PAGE = '/plugin/popn@asphyxia/cardless';

const sessions = new Map<string, Session>();

const prune = () => {
    const oldest = Date.now() - SESSION_MS;
    for (const [token, session] of sessions) {
        if (session.created < oldest) sessions.delete(token);
    }
};

/**
 * The game sends these three requests the xrpc 1.1 way: an HTTP GET without a body, the node's
 * attributes in the query (seen on M39 2026041500):
 *   GET //M39:J:D:A:2026041500/sppass/open?__encoding=SHIFT_JIS&__tag=...&fnc=open&srcid=...&sic=...
 * CORE only treats a POST as a game request and answers this GET with 404, so the game turns the 2D
 * code button off. Every other request of the game is a classic POST.
 *
 * Before CORE sees such a request, it is rewritten into the classic form CORE understands:
 *   POST /?model=M39:J:D:A:2026041500&f=sppass.open  <call model srcid><sppass ...attributes/></call>
 * CORE then routes it to open / lookup / close below and answers as for any other request.
 */
const XRPC11_GET = /^\/+([^/?]+)\/sppass\/(open|lookup|close)(?:\?(.*))?$/;
const escapeAttr = (value: string): string => String(value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const rewriteXrpc11Get = (req: any): void => {
    const match = XRPC11_GET.exec(String(req.url || ''));
    if (!match) return;
    const model = decodeURIComponent(match[1]);
    const method = match[2];
    const query = new URLSearchParams(match[3] || '');
    const attrs: { [name: string]: string } = {};
    for (const [name, value] of query) {
        if (!name.startsWith('__') && name != 'sic') attrs[name] = value;
    }
    attrs.method = method;
    attrs.model = model;
    const node = Object.keys(attrs).map(name => `${name}="${escapeAttr(attrs[name])}"`).join(' ');
    const body = Buffer.from(`<?xml version="1.0"?><call model="${escapeAttr(model)}" srcid="${escapeAttr(attrs.srcid || '')}"><sppass ${node}/></call>`);
    req.method = 'POST';
    req.url = `/?model=${model}&f=sppass.${method}`;
    req.headers['content-type'] = 'application/octet-stream';
    req.headers['content-length'] = String(body.length);
    delete req.headers['transfer-encoding'];
    // A GET has no body: Node ends the stream right after this event, so the body goes in first.
    req.push(body);
};

let bridgeInstalled = false;

/** Lets CORE answer the GET form of sppass.open / lookup / close (see above). Call once at startup. */
export const installXrpc11Bridge = (): void => {
    if (bridgeInstalled) return;
    bridgeInstalled = true;
    const emit = http.Server.prototype.emit;
    http.Server.prototype.emit = function (this: any, event: string, ...args: any[]) {
        if (event === 'request' && args[0] && args[0].method === 'GET') {
            try {
                rewriteXrpc11Get(args[0]);
            } catch (e) {
                console.warn(`[popn] cardless: could not rewrite ${args[0].url}: ${String(e)}`);
            }
        }
        return emit.call(this, event, ...args);
    };
};

/** High Cheers only: the M39 builds from 2025-12-18 on (the client code was checked in that game). */
export const isEnabledFor = (model: string): boolean => {
    if (!U.GetConfig('cardless_login')) return false;
    const date = parseInt((String(model).match(/:(\d+)$/) || [])[1], 10);
    return String(model).startsWith('M39') && date >= 2025121800;
};

const readIni = (): { [key: string]: string } => {
    const out: { [key: string]: string } = {};
    try {
        for (const line of String(fs.readFileSync(path.resolve('config.ini'), 'utf8')).split(/\r?\n/)) {
            if (line.startsWith('[')) break;     // plugin sections follow the core settings
            const m = line.match(/^\s*([A-Za-z_]+)\s*=\s*(.*?)\s*$/);
            if (m) out[m[1]] = m[2];
        }
    } catch (e) { }
    return out;
};

const webuiPort = (ini: { [key: string]: string }): number => {
    const args: string[] = process.argv || [];
    for (let i = 0; i < args.length - 1; i++) {
        if (args[i] == '-p' || args[i] == '--port') {
            const port = parseInt(args[i + 1], 10);
            if (port > 0) return port;
        }
    }
    return parseInt(ini.port, 10) || 8083;
};

/** The address a phone on the same network can reach: the bind address when it is one, else the first LAN address. */
const lanAddress = (ini: { [key: string]: string }): string => {
    const bind = String(ini.bind || '');
    if (/^\d+\.\d+\.\d+\.\d+$/.test(bind) && bind != '0.0.0.0' && !bind.startsWith('127.')) return bind;
    // virtual adapters (Hyper-V, WSL, VirtualBox, VMware, ...) come last: a phone cannot reach them
    const virtual = /vethernet|wsl|hyper-v|virtual|vmware|vbox|docker|loopback|bluetooth|tailscale|zerotier/i;
    const found: { address: string, virtual: boolean }[] = [];
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
        for (const address of interfaces[name] || []) {
            const v4 = address.family == 'IPv4' || address.family == 4;
            if (v4 && !address.internal && !String(address.address).startsWith('169.254.')) {
                found.push({ address: address.address, virtual: virtual.test(name) });
            }
        }
    }
    const rank = (a: { address: string, virtual: boolean }): number =>
        (a.virtual ? 10 : 0) + (a.address.startsWith('192.168.') ? 0 : a.address.startsWith('10.') ? 1
            : /^172\.(1[6-9]|2\d|3[01])\./.test(a.address) ? 2 : 3);
    found.sort((a, b) => rank(a) - rank(b));
    return found.length ? found[0].address : '127.0.0.1';
};

const pageUrl = (token: string): string => {
    let base = String(U.GetConfig('cardless_url') || '').trim().replace(/\/+$/, '');
    if (!base) {
        const ini = readIni();
        base = `http://${lanAddress(ini)}:${webuiPort(ini)}`;
    }
    return `${base}${PAGE}?t=${token}`;
};

/** JST, the format the game expects ("YYYY-MM-DDTHH:MM:SS"). */
const expireText = (time: number): string => new Date(time + 9 * 60 * 60 * 1000).toISOString().slice(0, 19);

const tokenOf = (data: any): string => {
    const attr = $(data).attr() || {};
    return String(attr['token'] || '');
};

export const open = async (_req: EamuseInfo, _data: any, send: EamuseSend): Promise<any> => {
    prune();
    const token = nodeCrypto.randomBytes(8).toString('hex');
    const session: Session = { token, created: Date.now() };
    sessions.set(token, session);
    return send.object({
        token: K.ITEM('str', token),
        expire_datetime: K.ITEM('str', expireText(session.created + SESSION_MS)),
        url: K.ITEM('str', pageUrl(token)),
        interval: K.ITEM('s32', POLL_SECONDS),
    });
};

export const lookup = async (_req: EamuseInfo, data: any, send: EamuseSend): Promise<any> => {
    prune();
    const token = tokenOf(data);
    const session = sessions.get(token);
    // without a card the game keeps asking until its own timer runs out, then opens a new session
    const result: any = {
        url: K.ITEM('str', pageUrl(token)),
        interval: K.ITEM('s32', POLL_SECONDS),
    };
    if (session && session.cardId) {
        result.card_type = K.ITEM('str', session.cardType);
        result.card_id = K.ITEM('str', session.cardId);
    }
    return send.object(result);
};

export const close = async (_req: EamuseInfo, data: any, send: EamuseSend): Promise<any> => {
    sessions.delete(tokenOf(data));
    return send.success();
};

interface CoreCard { cid: string, refid: string, created: number }

/**
 * The cards CORE knows, read from its own data file: plugins get no card ids from CORE.
 * The file is a list of JSON lines; a later line with the same _id replaces an earlier one.
 */
const readCards = (): CoreCard[] => {
    const docs = new Map<string, any>();
    const text = String(fs.readFileSync(path.resolve('savedata', 'core.db'), 'utf8'));
    for (const line of text.split('\n')) {
        if (!line.trim()) continue;
        let doc: any;
        try { doc = JSON.parse(line); } catch (e) { continue; }
        if (!doc || !doc._id) continue;
        if (doc.$$deleted) docs.delete(doc._id); else docs.set(doc._id, doc);
    }
    const cards: CoreCard[] = [];
    for (const doc of docs.values()) {
        if (doc.__s == 'card' && /^[0-9A-Fa-f]{16}$/.test(String(doc.cid || '')) && doc.__refid) {
            cards.push({ cid: String(doc.cid).toUpperCase(), refid: String(doc.__refid), created: Number(_.get(doc, 'createdAt.$$date', 0)) });
        }
    }
    return cards.sort((a, b) => a.created - b.created);
};

const activeSession = (data: any): Session | undefined => {
    prune();
    const session = sessions.get(String(_.get(data, 'token', '')));
    return session && !session.cardId ? session : undefined;
};

/** WebUI: the profiles that can log in with this code (needs a code that is still waiting). */
export const listProfiles = async (data: any, send?: WebUISend) => {
    if (!activeSession(data)) return send?.json({ ok: false, error: 'expired' });
    let cards: CoreCard[];
    try {
        cards = readCards();
    } catch (e) {
        return send?.json({ ok: false, error: 'cards' });
    }
    const withCard = new Set(cards.map(card => card.refid));
    const profiles = (await DB.Find<any>(null, { collection: 'profile' }))
        .filter(profile => profile.__refid && withCard.has(profile.__refid))
        .map(profile => ({ refid: profile.__refid, name: String(profile.name || '') }))
        .sort((a, b) => a.name.localeCompare(b.name));
    return send?.json({ ok: true, profiles });
};

/** WebUI: log the chosen profile in on the cabinet that shows this code. */
export const login = async (data: any, send?: WebUISend) => {
    const session = activeSession(data);
    if (!session) return send?.json({ ok: false, error: 'expired' });
    const refid = String(_.get(data, 'refid', ''));
    let card: CoreCard | undefined;
    try {
        card = readCards().find(c => c.refid == refid);
    } catch (e) {
        return send?.json({ ok: false, error: 'cards' });
    }
    if (!card) return send?.json({ ok: false, error: 'nocard' });
    session.refid = refid;
    session.cardId = card.cid;
    // 1: the old ICODE passes (E004...), 2: FeliCa
    session.cardType = card.cid.startsWith('E004') ? '1' : '2';
    return send?.json({ ok: true });
};
