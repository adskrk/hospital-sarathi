import { describe, expect, it } from 'vitest';
import {
  allTokensInActive,
  isFuzzyEcho,
  stripEchoPrefix,
  tokensMatch
} from '../voiceEcho.js';

const EN = 'Pharmacy is on the Ground Floor. Walk straight ahead and turn right at the reception desk.';
const TE = 'ఫార్మసీ గ్రౌండ్ ఫ్లోర్ లో ఉంది. నేరుగా వెళ్లి రిసెప్షన్ దగ్గర కుడివైపు తిరగండి.';
const HI = 'फार्मेसी भूतल पर है। सीधे जाइए और रिसेप्शन के पास दाईं ओर मुड़िए।';

describe('voiceEcho: separating assistant echo from user speech', () => {
  it('strips a leading echo of the assistant speech (English, Telugu, Hindi)', () => {
    expect(stripEchoPrefix('Pharmacy is on the Ground Floor walk straight ahead where is cardiology', EN)).toBe(
      'where is cardiology'
    );
    expect(stripEchoPrefix('ఫార్మసీ గ్రౌండ్ ఫ్లోర్ లో ఉంది నేరుగా వెళ్లి కార్డియాలజీ ఎక్కడ', TE)).toBe(
      'కార్డియాలజీ ఎక్కడ'
    );
    expect(stripEchoPrefix('फार्मेसी भूतल पर है सीधे जाइए एमआरआई कहाँ है', HI)).toBe('एमआरआई कहाँ है');
  });

  it('tolerates inflected/misspelled echo tokens but still strips only the echo', () => {
    // ASR heard "ఫార్మసీకి" / "ఫ్లోర్‌లో" slightly differently from the spoken text
    expect(stripEchoPrefix('ఫార్మసీకి గ్రౌండ్ ఫ్లోర్ లో ఉంది ఆపు', TE)).toBe('ఆపు');
  });

  it('never alters transcripts without a clear echo prefix (short or unrelated)', () => {
    expect(stripEchoPrefix('Where is Pharmacy?', EN)).toBe('Where is Pharmacy?');
    expect(stripEchoPrefix('ఫార్మసీ ఎక్కడ ఉంది?', TE)).toBe('ఫార్మసీ ఎక్కడ ఉంది?');
    expect(stripEchoPrefix('फार्मेसी कहाँ है', HI)).toBe('फार्मेसी कहाँ है');
    expect(stripEchoPrefix('anything', '')).toBe('anything');
  });

  it('detects pure echo only when 3+ tokens of the transcript come from the assistant text', () => {
    expect(isFuzzyEcho('walk straight ahead and turn right', EN)).toBe(true);
    expect(isFuzzyEcho('నేరుగా వెళ్లి రిసెప్షన్ దగ్గర', TE)).toBe(true);
    expect(isFuzzyEcho('सीधे जाइए और रिसेप्शन के पास', HI)).toBe(true);
    expect(isFuzzyEcho('pharmacy', EN)).toBe(false);
    expect(isFuzzyEcho('take me to radiology now', EN)).toBe(false);
  });

  it('allTokensInActive flags short echo fragments without matching real new destinations', () => {
    expect(allTokensInActive('ground floor', EN)).toBe(true);
    expect(allTokensInActive('cardiology', EN)).toBe(false);
    expect(allTokensInActive('కార్డియాలజీ', TE)).toBe(false);
  });

  it('tokensMatch allows only close prefix/inflection variants', () => {
    expect(tokensMatch('ఫార్మసీ', 'ఫార్మసీకి')).toBe(true);
    expect(tokensMatch('mri', 'mrinal')).toBe(false); // too short a stem
    expect(tokensMatch('scan', 'scanner')).toBe(false); // 4/7 < 0.75
  });
});
