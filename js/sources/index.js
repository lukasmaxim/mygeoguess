import { keys } from "../config.js";
import { usage } from "../usage.js";
import google from "./google.js";
import mapillary from "./mapillary.js";
import panoramax from "./panoramax.js";
import wikimedia from "./wikimedia.js";

/*
 * A source supplies locations and renders them. Shape:
 *   id, name, blurb, linkLabel
 *   key?      { label, help }            — shown in the keys dialog; source is unusable without it
 *   metered?  { unit, defaultCap, freeTier } — paid API: each render counts against a monthly cap
 *   prepare?  ({ key }) => Promise        — load SDKs once
 *   find      ({ lat, lng, used, key }) => Promise<Location|null>
 *               One lookup near (lat, lng). Return null when nothing fits; throw SourceError when the
 *               source cannot work at all. used(id) tells whether an id was already played.
 *               Location = { id, lat, lng, title, credit, link, thumb, ...render data }
 *   render    (host, location, { movement, key, fail }) => { zoom?(factor), reset?(), destroy() }
 *               Call fail(message) if the source breaks after rendering (e.g. key rejected late).
 */
export const SOURCES = [wikimedia, panoramax, google, mapillary];
export const SOURCE_BY_ID = Object.fromEntries(SOURCES.map((s) => [s.id, s]));
export const SOURCE_IDS = SOURCES.map((s) => s.id);

export const sourceReady = (s) => !s.key || Boolean(keys.get(s.id));
export const meterCap = (s) => usage.cap(s.id, s.metered.defaultCap);
export const meterLeft = (s) => Math.max(0, meterCap(s) - usage.used(s.id));
