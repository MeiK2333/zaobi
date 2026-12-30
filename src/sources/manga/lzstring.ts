/**
 * Minimal pure-TypeScript LZString `decompressFromBase64` implementation.
 * Used to decode Manhuagui's packed chapter manifest and `__VIEWSTATE` chapter lists
 * without relying on `eval`.
 */

const KEY_STR_BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=";
const BASE64_REV: Record<string, number> = {};
for (let i = 0; i < KEY_STR_BASE64.length; i++) {
  BASE64_REV[KEY_STR_BASE64.charAt(i)] = i;
}

export function decompressFromBase64(input: string): string {
  if (!input) return "";
  return decompress(input.length, 32, (index) => BASE64_REV[input.charAt(index)] ?? 0);
}

function decompress(
  length: number,
  resetValue: number,
  getNextValue: (index: number) => number,
): string {
  const dictionary: string[] = [];
  let enlargeIn = 4;
  let dictSize = 4;
  let numBits = 3;
  let entry = "";
  const result: string[] = [];
  let w = "";

  const data = { val: getNextValue(0), position: resetValue, index: 1 };

  const readBits = (maxPower: number): number => {
    let bits = 0;
    let power = 1;
    while (power !== maxPower) {
      const resb = data.val & data.position;
      data.position >>= 1;
      if (data.position === 0) {
        data.position = resetValue;
        data.val = getNextValue(data.index++);
      }
      bits |= (resb > 0 ? 1 : 0) * power;
      power <<= 1;
    }
    return bits;
  };

  for (let i = 0; i < 3; i++) {
    dictionary[i] = String(i);
  }

  const next = readBits(4);
  let c: string;
  switch (next) {
    case 0:
      c = String.fromCharCode(readBits(256));
      break;
    case 1:
      c = String.fromCharCode(readBits(65536));
      break;
    case 2:
      return "";
    default:
      return "";
  }

  dictionary[3] = c;
  w = c;
  result.push(c);

  while (true) {
    if (data.index > length) return "";
    let code = readBits(1 << numBits);
    switch (code) {
      case 0:
        dictionary[dictSize++] = String.fromCharCode(readBits(256));
        code = dictSize - 1;
        enlargeIn--;
        break;
      case 1:
        dictionary[dictSize++] = String.fromCharCode(readBits(65536));
        code = dictSize - 1;
        enlargeIn--;
        break;
      case 2:
        return result.join("");
    }

    if (enlargeIn === 0) {
      enlargeIn = 1 << numBits;
      numBits++;
    }

    if (dictionary[code] !== undefined) {
      entry = dictionary[code];
    } else if (code === dictSize) {
      entry = w + w.charAt(0);
    } else {
      return "";
    }

    result.push(entry);
    dictionary[dictSize++] = w + entry.charAt(0);
    enlargeIn--;
    w = entry;

    if (enlargeIn === 0) {
      enlargeIn = 1 << numBits;
      numBits++;
    }
  }
}
