import { describe, expect, it } from "vitest";
import { isAcceptedEntry } from "../lib/tdk";

// fe, Fe, ve, fut, kâr, futbol, tren, jale, mektep, akrobat, aft: sozluk.gov.tr/gts yanıtlarından (kısaltılmış). kâinat ve "örnek": varsayımsal örnekler.
const fe = { madde: "fe", ozel_mi: "0", lisan: "", anlamlarListe: [{ anlam: "Türk alfabesinin yedinci harfinin adı, okunuşu" }] };
const feSymbol = { madde: "Fe", ozel_mi: "0", lisan: "", anlamlarListe: [{ anlam: "Demir elementinin simgesi" }] };
const veLetter = { madde: "ve", ozel_mi: "0", lisan: "", anlamlarListe: [{ anlam: "Türk alfabesinin yirmi yedinci harfinin adı, okunuşu" }] };
const veConj = { madde: "ve", ozel_mi: "0", lisan: "Arapça ve", anlamlarListe: [{ anlam: "İki kelime veya iki cümle arasına girerek aralarında bir bağ olduğunu anlatan söz" }] };
const fut = { madde: "fut", ozel_mi: "0", lisan: "İngilizce foot", anlamlarListe: [{ anlam: "► ayak" }] };
const kar = { madde: "kâr", ozel_mi: "0", lisan: "Farsça kār", anlamlarListe: [{ anlam: "Alışveriş işlerinin sağladığı para kazancı; getiri" }, { anlam: "► yarar" }] };
const futbol = { madde: "futbol", ozel_mi: "0", lisan: "İngilizce football", anlamlarListe: [{ anlam: "Topu, kafa veya ayak vuruşları ile karşı kaleye sokma kuralına dayanan ve biri kaleci olmak üzere on birer kişilik iki takım arasında oynanan top oyunu; ayak topu" }] };
const tren = { madde: "tren", ozel_mi: "0", lisan: "Fransızca train", anlamlarListe: [{ anlam: "Demir yolunda yolcu ve yük taşımakta kullanılan, bir veya birkaç lokomotif tarafından çekilen vagonlar dizisi; katar, şimendifer" }] };
const jale = {
  madde: "jale", ozel_mi: "0", lisan: "Farsça jāle",
  anlamlarListe: [{ anlam: "► çiy", ozelliklerListe: [{ tam_adi: "isim" }, { tam_adi: "eskimiş" }] }],
};
const mektep = {
  madde: "mektep", ozel_mi: "0", lisan: "Arapça mekteb",
  anlamlarListe: [{
    anlam: "► okul",
    orneklerListe: [{ ornek: "Atatürk'ün hemen herkesin gördüğü, mektep kitaplarına kadar geçmiş bir fotoğrafı vardır." }],
    ozelliklerListe: [{ tam_adi: "isim" }, { tam_adi: "eskimiş" }],
  }],
};
const mixed = {
  madde: "örnek", ozel_mi: "0", lisan: "",
  anlamlarListe: [{ anlam: "Güncel anlam", ozelliklerListe: [{ tam_adi: "isim" }] }, { anlam: "Eski anlam", ozelliklerListe: [{ tam_adi: "eskimiş" }] }],
};
const kainat = { madde: "kâinat", ozel_mi: "0", lisan: "Arapça kāʾināt", anlamlarListe: [{ anlam: "► evren" }] };

describe("TDK filtreleri", () => {
  it("sadece harf adı olan maddeler reddedilir", () => {
    expect(isAcceptedEntry(fe, "fe")).toBe(false);
    expect(isAcceptedEntry(veLetter, "ve")).toBe(false);
  });
  it("harf adının yanında başka maddesi olan kelime kabul edilir", () => {
    expect([veLetter, veConj].some((e) => isAcceptedEntry(e, "ve"))).toBe(true);
  });
  it("kimyasal simge (büyük harfli) reddedilir", () => {
    expect(isAcceptedEntry(feSymbol, "fe")).toBe(false);
  });
  it("sadece Türkçe karşılığa yönlendiren alıntı kelimeler de kabul edilir", () => {
    expect(isAcceptedEntry(fut, "fut")).toBe(true);
    const akrobat = { madde: "akrobat", ozel_mi: "0", lisan: "Fransızca acrobate", anlamlarListe: [{ anlam: "► cambaz" }] };
    const aft = { madde: "aft", ozel_mi: "0", lisan: "Fransızca aphte", anlamlarListe: [{ anlam: "► pamukçuk" }] };
    expect(isAcceptedEntry(akrobat, "akrobat")).toBe(true);
    expect(isAcceptedEntry(aft, "aft")).toBe(true);
  });
  it("eskimiş kelimeler (örnek cümlesi olsun olmasın) kabul edilir", () => {
    expect(isAcceptedEntry(jale, "jale")).toBe(true);
    expect(isAcceptedEntry(mektep, "mektep")).toBe(true);
    expect(isAcceptedEntry(mixed, "örnek")).toBe(true);
  });
  it("kendi tanımı olan alıntı kelimeler ve Arapça/Farsça kökenliler kabul edilir", () => {
    expect(isAcceptedEntry(futbol, "futbol")).toBe(true);
    expect(isAcceptedEntry(tren, "tren")).toBe(true);
    expect(isAcceptedEntry(kar, "kar")).toBe(true);
    expect(isAcceptedEntry(kainat, "kainat")).toBe(true);
  });
});
