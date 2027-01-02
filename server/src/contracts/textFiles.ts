/** Shared routing hint. Unknown extensions are tried as text; the reader validates bytes. */
const binaryExtension = /\.(?:png|jpe?g|gif|webp|avif|heic|ico|bmp|tiff?|pdf|pptx?|docx?|xlsx?|od[ptsg]|rtf|mp4|webm|ogv|mov|mkv|avi|mp3|wav|m4a|3gp|flac|ogg|oga|opus|zip|7z|rar|gz|bz2|xz|tar|zst|woff2?|ttf|otf|eot|exe|dll|so|dylib|bin|dat|db|sqlite3?|wasm|class|jar|apk|dmg|iso)$/i;

export function isTextPath(path: string): boolean {
  return !!path && !path.includes('://') && !path.endsWith('/') && !binaryExtension.test(path);
}

export function isMarkdownPath(path: string): boolean {
  return isTextPath(path) && /\.(?:md|markdown|board)$/i.test(path);
}

/** Kept as a matcher for media callers; the policy is shared with the native API. */
export const textPathMatcher = { test: isTextPath };
