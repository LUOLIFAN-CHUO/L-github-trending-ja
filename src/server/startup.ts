// 起動の 1 行と ANTHROPIC_API_KEY が無いときの警告（06 §2・§4・§6）

const pad = (n: number) => String(n).padStart(2, "0");
const localTime = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

export function startupLines(options: {
  name: string;
  version: string;
  port: number;
  file: string;
  fetchedAt: Date | null;
  /** 有無だけを見る。値は読まず、出さない（R-07-12） */
  env: Record<string, string | undefined>;
}): string[] {
  const saved = options.fetchedAt
    ? `${localTime(options.fetchedAt)} に取得`
    : "なし";
  const lines = [
    `${options.name} ${options.version} — http://localhost:${options.port} — 保存ファイル: ${options.file}（保存した一覧: ${saved}）`,
  ];
  if (!options.env.ANTHROPIC_API_KEY) {
    lines.push("ANTHROPIC_API_KEY が設定されていないため、翻訳は失敗します");
  }
  return lines;
}
