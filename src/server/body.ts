// 外から来た本文を上限のバイト数までだけ読む（05 API-02 Process 3、API-04 Process 2）

/**
 * 上限を超えた分は読まずに打ち切る。上限で切れた文字の途中のバイトは捨てる。
 * 使うのは冒頭だけなので、切ったことは返さない
 */
export async function readLimited(
  res: Response,
  maxBytes: number,
  rejectOversize = false,
): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let left = maxBytes;
  while (left > 0 || rejectOversize) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    if (rejectOversize && value.length > left) {
      await reader.cancel();
      throw new Error("Response exceeds byte limit");
    }
    const chunk = value.length > left ? value.subarray(0, left) : value;
    left -= chunk.length;
    // stream: true で、途中で切れた文字は次の読み取りまで持ち越す（最後まで来なければ捨てる）
    text += decoder.decode(chunk, { stream: true });
  }
  await reader.cancel();
  return text;
}
