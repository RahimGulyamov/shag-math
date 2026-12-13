import { ServiceError } from "./protocol";
export function decodeImage(image: string) {
  const match = image.match(
    /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/,
  );
  if (!match) throw new ServiceError(400, "Выберите JPEG, PNG или WebP.");
  let bytes: string;
  try {
    bytes = atob(match[2]);
  } catch {
    throw new ServiceError(400, "Изображение повреждено");
  }
  if (bytes.length > 5 * 1024 * 1024)
    throw new ServiceError(413, "Фотография должна быть меньше 5 MB.");
  const magic =
    match[1] === "jpeg"
      ? bytes.startsWith("\xff\xd8\xff")
      : match[1] === "png"
        ? bytes.startsWith("\x89PNG\r\n\x1a\n")
        : bytes.startsWith("RIFF") && bytes.slice(8, 12) === "WEBP";
  if (!magic)
    throw new ServiceError(
      400,
      "Формат фотографии не соответствует её содержимому.",
    );
  return {
    mime: `image/${match[1]}`,
    extension: match[1],
    bytes: Uint8Array.from(bytes, (c) => c.charCodeAt(0)),
  };
}
export function validateImage(image: string) {
  decodeImage(image);
}
