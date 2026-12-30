import { fetchJson, preloadImage, stripHtml } from "../util.js";
import { mountPhoto } from "../viewers/photo.js";

const API = "https://commons.wikimedia.org/w/api.php?";

// Commons titles and categories: reject indoor, close-up and non-place shots; require an outdoor-place hint.
const BAD = /\b(maps?|karte|carte|plan|logo|flag|coat of arms|wappen|diagram|chart|interiors?|inside|indoors?|museums?|exhibits?|exhibitions?|collections?|paintings?|portraits?|drawings?|sketch|engraving|postcards?|documents?|scan|inscriptions?|plaques?|graves?|tombs?|details?|close-?up|macro|insects?|birds?|flowers?|statues?|sculptures?|busts?|reliefs?|showcases?|vitrines?|altar|organ|stained|ceiling|fresco|icons?|food|dishes|people|animals|speaking|speech|conferences?|rally|concerts?|players?|females?|males?|men|women|writers|politicians|actors|musicians|athletes|species|genus|plants?|fungi|events?|vehicles|trains?|locomotives?|aircraft|ships?|awards?|ceremony|ISS\d+|view of earth|astronaut|protest(s|ers?)?|demonstrations?|riots?|tear gas|murals?|artworks?|stores?|guns?|weapons?|crypts?|cripta|lobb(y|ies)|staircases?|escalators?|corridors?|rooms?|int[ée]rieurs?|innenraum|innenansicht|museo|mus[ée]e|museu|muzeum)\b/i;
// Maintenance and heritage-list categories say nothing about the view, but contain hint words ("Information field template", "Listed buildings in ...").
const NOISE = /information field template|listed buildings|taken with|uploaded (with|via)|reviewed by|flickr stream/i;
const OUTDOOR = /\b(streets?|roads?|avenues?|highways?|lanes?|views?|landscapes?|villages?|towns?|cit(y|ies)scapes?|skylines?|rivers?|lakes?|beach(es)?|coast(s|lines?)?|mountains?|hills?|valleys?|bridges?|squares?|parks?|buildings|houses|exteriors?|neighbou?rhoods?|districts?|countryside|panoramas?|panoramio|aerial|mapillary|geograph|fields?|forests?|harbou?rs?|ports?)\b/i;
const STREET_LEVEL = /\b(mapillary|geograph|panoramio|streets?|roads?|avenues?|lanes?)\b/i;

function acceptable(p) {
  const ii = p.imageinfo?.[0];
  if (!ii || !p.coordinates?.[0] || ii.mime !== "image/jpeg" || ii.width < 1200) return false;
  const ratio = ii.width / ii.height;
  if (ratio < 1.25 || ratio > 2.4) return false;
  const categories = (ii.extmetadata?.Categories?.value || "").replace(/_/g, " ").split("|").filter((c) => !NOISE.test(c));
  const text = [p.title, ...categories].join(" | ");
  return !BAD.test(text) && OUTDOOR.test(text);
}

function weightedPick(list) {
  const weights = list.map((p) => (STREET_LEVEL.test(p.title) ? 4 : 1));
  let r = Math.random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < list.length; i++) if ((r -= weights[i]) <= 0) return list[i];
  return list[list.length - 1];
}

export default {
  id: "wikimedia",
  name: "Wikimedia photos",
  blurb: "Geotagged photos from Wikimedia Commons. Free, no key. Flat photos, mixed quality.",
  linkLabel: "View on Wikimedia Commons",

  async find({ lat, lng, used }) {
    const params = new URLSearchParams({
      action: "query", format: "json", origin: "*",
      generator: "geosearch", ggscoord: `${lat.toFixed(4)}|${lng.toFixed(4)}`,
      ggsradius: "10000", ggslimit: "100", ggsnamespace: "6",
      // colimit: without it Commons returns coordinates for only the first 10 pages.
      prop: "imageinfo|coordinates", colimit: "max", iiprop: "url|size|mime|extmetadata", iiurlwidth: "1600",
      iiextmetadatafilter: "Artist|LicenseShortName|ObjectName|Categories",
    });
    const data = await fetchJson(API + params);
    const good = Object.values(data.query?.pages || {}).filter((p) => acceptable(p) && !used(p.pageid));
    if (!good.length) return null;
    const p = weightedPick(good);
    const ii = p.imageinfo[0], meta = ii.extmetadata || {}, c = p.coordinates[0];
    const src = ii.thumburl || ii.url;
    await preloadImage(src);
    // Flickr imports name the uploader's home town ("Jane Doe from Lyon, France"); drop it, it can mislead or leak.
    const artist = stripHtml(meta.Artist?.value).replace(/\s+from\s+.+$/i, "") || "Unknown";
    const license = stripHtml(meta.LicenseShortName?.value);
    return {
      id: p.pageid, lat: c.lat, lng: c.lon, src,
      title: stripHtml(meta.ObjectName?.value) || p.title.replace(/^File:/, "").replace(/\.[a-z]+$/i, ""),
      credit: license ? `${artist} · ${license}` : artist,
      link: ii.descriptionurl, thumb: src,
    };
  },

  render(host, loc, { movement }) {
    return mountPhoto(host, loc.src, { zoomable: movement !== "nmpz" });
  },
};
