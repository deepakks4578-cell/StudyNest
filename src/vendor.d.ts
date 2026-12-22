declare module 'multer' { const multer: any; export default multer; }
declare module 'pdf-parse' { const pdfParse: (buffer: Buffer) => Promise<{ text?: string }>; export default pdfParse; }
declare module 'tesseract.js' { export function createWorker(language?: string): Promise<{ recognize(buffer: Buffer): Promise<{ data: { text?: string } }>; terminate(): Promise<void> }>; }
