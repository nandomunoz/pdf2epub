import { describe, expect, it } from 'vitest';
import { cleanOcr, arabicLooksReversed, detectLangs, isPageNumber, joinLines, looksLikeFormula, marginKey, normalizeArabic, textQuality, arabicPunct, isSpeck, isWatermark } from '../src/lib/text';

const AR = 'الحمد لله الذي علم بالقلم علم الإنسان ما لم يعلم والصلاة على النبي الكريم وعلى آله وصحبه أجمعين أما بعد فهذه رسالة مختصرة في المعرفة والحكمة والثقافة العربية';

describe('normalizeArabic', () => {
  it('convierte formas de presentación y conserva diacríticos y tatweel', () => {
    // ﻻ (lam-alef aislada) y ﺍ (alef aislada)
    expect(normalizeArabic(String.fromCodePoint(0xfefb) + String.fromCodePoint(0xfe8d))).toBe('لا' + 'ا');
    expect(normalizeArabic('كَتَبَ')).toBe('كَتَبَ');
    expect(normalizeArabic('كـتـاب')).toBe('كـتـاب');
  });
});

describe('arabicLooksReversed', () => {
  it('acepta texto en orden lógico', () => {
    expect(arabicLooksReversed(AR + ' المكتبة الجامعة المدرسة الحديقة القرية')).toBe(false);
  });
  it('detecta texto con las letras al revés', () => {
    const rev = (AR + ' المكتبة الجامعة المدرسة الحديقة القرية').split(' ').map((w) => [...w].reverse().join('')).join(' ');
    expect(arabicLooksReversed(rev)).toBe(true);
  });
});

describe('textQuality', () => {
  it('pide OCR si no hay texto', () => {
    expect(textQuality('  12 ').ok).toBe(false);
  });
  it('acepta prosa normal', () => {
    expect(textQuality('Era una mañana tranquila en el pueblo y los vecinos salían a la plaza para hablar del tiempo.').ok).toBe(true);
  });
  it('rechaza caracteres privados de una fuente sin mapa', () => {
    const junk = String.fromCodePoint(0xe001).repeat(40) + ' texto';
    expect(textQuality(junk).ok).toBe(false);
  });
  it('rechaza latín sin vocales', () => {
    expect(textQuality('Bcdf ghjk lmnp qrst vwxz bcdf ghjk lmnp qrst vwxz bcdf ghjk lmnp qrst vwxz bcdf ghjk lmnp qrst').ok).toBe(false);
  });
});

describe('detectLangs', () => {
  it('distingue español, inglés y árabe', () => {
    expect(detectLangs('El niño y la niña fueron a la escuela por la mañana con sus amigos de la clase.')[0]).toBe('spa');
    expect(detectLangs('The children went to the school in the morning with their friends from the class.')[0]).toBe('eng');
    expect(detectLangs(AR)[0]).toBe('ara');
  });
  it('detecta libros mixtos', () => {
    expect(detectLangs(AR + ' The history of the world is long and it was written by many people.')).toEqual(['ara', 'eng']);
  });
});

describe('joinLines', () => {
  it('deshace guiones claros', () => {
    expect(joinLines('la conver-', 'sión del libro')).toBe('la conversión del libro');
  });
  it('no toca guiones ante mayúscula', () => {
    expect(joinLines('Hispano-', 'Americano')).toBe('Hispano- Americano');
  });
});

describe('cabeceras y números', () => {
  it('reconoce números de página', () => {
    expect(isPageNumber('12')).toBe(true);
    expect(isPageNumber('- 145 -')).toBe(true);
    expect(isPageNumber('xiv')).toBe(true);
    expect(isPageNumber('١٢٣')).toBe(true);
    expect(isPageNumber('Capítulo 2')).toBe(false);
  });
  it('la clave ignora los números', () => {
    expect(marginKey('Historia de Roma 12')).toBe(marginKey('Historia de Roma 13'));
  });
});

describe('cleanOcr', () => {
  it('quita marcas de dirección y signos sueltos tras el punto', () => {
    expect(cleanOcr('\u{200E}١\u{200F} الفصل')).toBe('١ الفصل');
    expect(cleanOcr('Fin del párrafo. -')).toBe('Fin del párrafo.');
    expect(cleanOcr('Dijo: «hola»')).toBe('Dijo: «hola»');
  });
});

describe('looksLikeFormula', () => {
  it('detecta fórmulas y no prosa', () => {
    expect(looksLikeFormula('x² + y² = r² ± √(a·b)')).toBe(true);
    expect(looksLikeFormula('El precio subió un 20 % en el año 2020.')).toBe(false);
  });
});

describe('marcas de agua', () => {
  it('reconoce las de las webs de libros escaneados y respeta el texto normal', () => {
    expect(isWatermark('http://kotob.has.it/')).toBe(true);
    expect(isWatermark('www.noor-book.com')).toBe(true);
    expect(isWatermark('مكتبة نور')).toBe(true);
    expect(isWatermark('عند حسن ظن إخواننا بنا ليس الأمر كذلك')).toBe(false);
    expect(isWatermark('Véase www.ejemplo.com y el capítulo 3 para más detalles sobre la historia de la imprenta en Europa y su difusión')).toBe(false);
  });
});

describe('OCR en árabe', () => {
  it('no añade un idioma latino por el ruido del OCR', () => {
    const ar = 'عند حسن ظن إخواننا بنا ليس الأمر كذلك الحقيقة التي أشعر بها من قرارة نفسي أنني حينما أسمع مثل هذا الكلام';
    expect(detectLangs(ar + ' Hb Tz xQ rrk lmP Zw')).toEqual(['ara']);
    expect(detectLangs(ar + ' AA A A y a SUI ie TL ELN bn dia ANDE pue all IS calle A LN Calle Cite e NV')).toEqual(['ara']);
    expect(detectLangs(ar + ' el libro de la historia y los textos')).toEqual(['ara', 'spa']);
  });
  it('pone la coma, el punto y coma y la interrogación árabes tras una letra árabe', () => {
    expect(arabicPunct('عديدة, وكانت')).toBe('عديدة، وكانت');
    expect(arabicPunct('ماذا?')).toBe('ماذا؟');
    expect(arabicPunct('one, two? 1,5')).toBe('one, two? 1,5');
    expect(arabicPunct('الأدباء» ألا')).toBe('الأدباء، ألا');
    expect(arabicPunct('قال: «إن الله» ثم')).toBe('قال: «إن الله» ثم');
  });
  it('reconoce las motas y respeta números y palabras', () => {
    expect(isSpeck('٠', 27)).toBe(true);
    expect(isSpeck(':', 60)).toBe(true);
    expect(isSpeck('ٍّ', 0)).toBe(true);
    expect(isSpeck('12', 90)).toBe(false);
    expect(isSpeck('في', 20)).toBe(false);
    expect(isSpeck('١', 79, 0.13)).toBe(true);
    expect(isSpeck('١', 79, 1)).toBe(false);
  });
});
