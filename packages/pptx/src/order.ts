/**
 * Child element sequences from the ECMA-376 schemas. PowerPoint rejects (or "repairs") files
 * whose children are out of order, so every insertion goes through insertInOrder() with one
 * of these lists.
 */
export const FILLS = ["a:noFill", "a:solidFill", "a:gradFill", "a:blipFill", "a:pattFill", "a:grpFill"] as const;

export const ORDER = {
  presentation: [
    "p:sldMasterIdLst", "p:notesMasterIdLst", "p:handoutMasterIdLst", "p:sldIdLst", "p:sldSz", "p:notesSz", "p:smartTags",
    "p:embeddedFontLst", "p:custShowLst", "p:photoAlbum", "p:custDataLst", "p:kinsoku", "p:defaultTextStyle", "p:modifyVerifier", "p:extLst",
  ],
  // mc:AlternateContent is where PowerPoint puts transitions that need p14/p159 features.
  sld: ["p:cSld", "p:clrMapOvr", "p:transition", "mc:AlternateContent", "p:timing", "p:extLst"],
  cSld: ["p:bg", "p:spTree", "p:custDataLst", "p:controls", "p:extLst"],
  timing: ["p:tnLst", "p:bldLst", "p:extLst"],
  sp: ["p:nvSpPr", "p:spPr", "p:style", "p:txBody", "p:extLst"],
  spPr: ["a:xfrm", "a:custGeom", "a:prstGeom", ...FILLS, "a:ln", "a:effectLst", "a:effectDag", "a:scene3d", "a:sp3d", "a:extLst"],
  grpSpPr: ["a:xfrm", ...FILLS, "a:effectLst", "a:effectDag", "a:scene3d", "a:extLst"],
  xfrm: ["a:off", "a:ext", "a:chOff", "a:chExt"],
  ln: [...FILLS, "a:prstDash", "a:custDash", "a:round", "a:bevel", "a:miter", "a:headEnd", "a:tailEnd", "a:extLst"],
  bodyPr: ["a:prstTxWarp", "a:noAutofit", "a:normAutofit", "a:spAutoFit", "a:scene3d", "a:sp3d", "a:flatTx", "a:extLst"],
  txBody: ["a:bodyPr", "a:lstStyle", "a:p"],
  pPr: [
    "a:lnSpc", "a:spcBef", "a:spcAft", "a:buClrTx", "a:buClr", "a:buSzTx", "a:buSzPct", "a:buSzPts", "a:buFontTx", "a:buFont",
    "a:buNone", "a:buAutoNum", "a:buChar", "a:buBlip", "a:tabLst", "a:defRPr", "a:extLst",
  ],
  rPr: [
    "a:ln", ...FILLS, "a:effectLst", "a:effectDag", "a:highlight", "a:uLnTx", "a:uLn", "a:uFillTx", "a:uFill",
    "a:latin", "a:ea", "a:cs", "a:sym", "a:hlinkClick", "a:hlinkMouseOver", "a:rtl", "a:extLst",
  ],
  tcPr: ["a:lnL", "a:lnR", "a:lnT", "a:lnB", "a:lnTlToBr", "a:lnBlToTr", "a:cell3D", ...FILLS, "a:headers", "a:extLst"],
  cNvPr: ["a:hlinkClick", "a:hlinkHover", "a:extLst"],
} as const;
