// These ranges are all in the BMP, so a CJK run's UTF-16 length is its word count.
// Other whitespace-delimited runs count once if they contain a letter or number.
const cjk = '\\u3040-\\u30ff\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff\\uac00-\\ud7af';
const runs = new RegExp('([' + cjk + ']+)|[^\\s' + cjk + ']+', 'gu');
const word = /[\p{L}\p{N}]/u;

export function countWords(text: string) {
  let count = 0, run: RegExpExecArray | null;
  while ((run = runs.exec(text))) {
    if (run[1]) count += run[1].length;
    else if (word.test(run[0])) count++;
  }
  return count;
}
