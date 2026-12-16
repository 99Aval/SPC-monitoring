/** Puts a caption strip above an exported chart image so a saved PNG still says what it shows and when. */
export function withCaption(url: string, lines: string[], colors: { background: string; ink: string; muted: string }): Promise<string> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      const scale = 2;
      const pad = 14 * scale;
      const lineHeight = 18 * scale;
      const strip = pad + lines.length * lineHeight;
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height + strip;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(url);
      ctx.fillStyle = colors.background;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.textBaseline = "top";
      lines.forEach((line, i) => {
        ctx.font = `${i === 0 ? "600 " : ""}${(i === 0 ? 13 : 11) * scale}px Archivo, ui-sans-serif, system-ui, sans-serif`;
        ctx.fillStyle = i === 0 ? colors.ink : colors.muted;
        ctx.fillText(line, pad, pad / 2 + i * lineHeight);
      });
      ctx.drawImage(image, 0, strip);
      resolve(canvas.toDataURL("image/png"));
    };
    image.onerror = () => resolve(url);
    image.src = url;
  });
}
