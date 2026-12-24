export const references = {
  schneider: ["Schneider CA, Rasband WS, Eliceiri KW", "NIH Image to ImageJ: 25 years of image analysis", "Nature Methods 9:671–675", 2012, "10.1038/nmeth.2089"],
  schindelin: ["Schindelin J, Arganda-Carreras I, Frise E, et al.", "Fiji: an open-source platform for biological-image analysis", "Nature Methods 9:676–682", 2012, "10.1038/nmeth.2019"],
  sternberg: ["Sternberg SR", "Biomedical image processing", "Computer 16(1):22–34", 1983, "10.1109/MC.1983.1654163"],
  otsu: ["Otsu N", "A threshold selection method from gray-level histograms", "IEEE Trans. Syst. Man Cybern. 9:62–66", 1979, "10.1109/TSMC.1979.4310076"],
  zack: ["Zack GW, Rogers WE, Latt SA", "Automatic measurement of sister chromatid exchange frequency", "J. Histochem. Cytochem. 25:741–753", 1977, "10.1177/25.7.70454"],
  yen: ["Yen JC, Chang FJ, Chang S", "A new criterion for automatic multilevel thresholding", "IEEE Trans. Image Process. 4:370–378", 1995, "10.1109/83.366472"],
  li: ["Li CH, Tam PKS", "An iterative algorithm for minimum cross entropy thresholding", "Pattern Recognit. Lett. 19:771–776", 1998, "10.1016/S0167-8655(98)00057-9"],
  ridler: ["Ridler TW, Calvard S", "Picture thresholding using an iterative selection method", "IEEE Trans. Syst. Man Cybern. 8:630–632", 1978, "10.1109/TSMC.1978.4310039"],
  tsai: ["Tsai WH", "Moment-preserving thresholding: a new approach", "Comput. Vis. Graph. Image Process. 29:377–393", 1985, "10.1016/0734-189X(85)90133-1"],
  manders: ["Manders EMM, Verbeek FJ, Aten JA", "Measurement of co-localization of objects in dual-colour confocal images", "J. Microsc. 169:375–382", 1993, "10.1111/j.1365-2818.1993.tb03313.x"],
  costes: ["Costes SV, Daelemans D, Cho EH, et al.", "Automatic and quantitative measurement of protein-protein colocalization in live cells", "Biophys. J. 86:3993–4003", 2004, "10.1529/biophysj.103.038422"],
  stringer: ["Stringer C, Wang T, Michaelos M, Pachitariu M", "Cellpose: a generalist algorithm for cellular segmentation", "Nature Methods 18:100–106", 2021, "10.1038/s41592-020-01018-x"],
} as const satisfies Record<string, readonly [string, string, string, number, string]>;
export type ReferenceId = keyof typeof references;
