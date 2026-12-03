export default async (req) => {
  const reqUrl = new URL(req.url);
  const targetUrl = reqUrl.searchParams.get("url");
  const referer = reqUrl.searchParams.get("referer") || "";

  if (!targetUrl) {
    return new Response("Missing url parameter", { status: 400 });
  }

  const headers = {
    "User-Agent":
      "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
  };

  if (referer) {
    headers["Referer"] = referer;
    headers["Origin"] = referer.replace(/\/+$/, "");
  }

  const range = req.headers.get("range");
  if (range) {
    headers["Range"] = range;
  }

  let upstream;
  try {
    upstream = await fetch(targetUrl, { headers });
  } catch (err) {
    return new Response("Proxy fetch failed: " + err.message, { status: 502 });
  }

  const contentType = upstream.headers.get("content-type") || "application/octet-stream";
  const isM3u8 =
    contentType.toLowerCase().includes("mpegurl") ||
    targetUrl.split("?")[0].toLowerCase().endsWith(".m3u8");

  // Agar M3U8 playlist hai, toh andar ke saare links ko /proxy se route karo
  if (isM3u8 && upstream.ok) {
    const text = await upstream.text();
    const rewritten = text
      .split(/\r?\n/)
      .map((line) => {
        const trimmed = line.trim();
        if (!trimmed) return line;
        if (trimmed.startsWith("#")) {
          return line.replace(/URI="([^"]+)"/g, (_, uri) => {
            const full = new URL(uri, targetUrl).href;
            return `URI="/proxy?url=${encodeURIComponent(full)}&referer=${encodeURIComponent(referer)}"`;
          });
        }
        const full = new URL(trimmed, targetUrl).href;
        return `/proxy?url=${encodeURIComponent(full)}&referer=${encodeURIComponent(referer)}`;
      })
      .join("\n");

    return new Response(rewritten, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.apple.mpegurl",
        "Access-Control-Allow-Origin": "*",
      },
    });
  }

  // Video segments (.ts / .m4s / .key) ko directly stream karo
  const respHeaders = new Headers({
    "Content-Type": contentType,
    "Access-Control-Allow-Origin": "*",
  });

  if (upstream.headers.has("content-length")) {
    respHeaders.set("Content-Length", upstream.headers.get("content-length"));
  }
  if (upstream.headers.has("content-range")) {
    respHeaders.set("Content-Range", upstream.headers.get("content-range"));
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers: respHeaders,
  });
};

export const config = {
  path: "/proxy",
};
