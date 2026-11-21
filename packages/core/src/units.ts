/** English Metric Units: the integer unit of OOXML drawings. */
export const EMU_PER_PT = 12700;
export const EMU_PER_INCH = 914400;
export const EMU_PER_CM = 360000;

export const ptToEmu = (pt: number): number => Math.round(pt * EMU_PER_PT);
export const emuToPt = (emu: number): number => emu / EMU_PER_PT;
export const inToEmu = (inch: number): number => Math.round(inch * EMU_PER_INCH);
export const cmToEmu = (cm: number): number => Math.round(cm * EMU_PER_CM);
/** Round to 2 decimals for compact, stable JSON output. */
export const round2 = (n: number): number => Math.round(n * 100) / 100;
