/* Векторная сцена Guardian: перенесена из Guardian-Home (V09, планктон на усе — из V10). whale.js берёт из неё calm (плавание), baseFrame (еда) и smile (растворение в улыбку и превращение её в логотип). */
const svg="<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"1440\" height=\"720\" viewBox=\"20 8 720 360\" fill=\"none\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><title>Guardian · V02</title><defs><linearGradient id=\"skin\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#89c8fc\" stop-opacity=\"1\"/><stop offset=\".13\" stop-color=\"#3564a0\" stop-opacity=\"1\"/><stop offset=\".31\" stop-color=\"#173866\" stop-opacity=\"1\"/><stop offset=\".53\" stop-color=\"#0a2141\" stop-opacity=\"1\"/><stop offset=\".72\" stop-color=\"#06152e\" stop-opacity=\"1\"/><stop offset=\"0.8333333333333334\" stop-color=\"#0e2046\" stop-opacity=\"1\"/><stop offset=\"1\" stop-color=\"#352f69\" stop-opacity=\"1\"/></linearGradient><radialGradient id=\"dome\" cx=\".15\" cy=\".12\" r=\".6\"><stop offset=\"0\" stop-color=\"#a6e1ff\" stop-opacity=\".76\"/><stop offset=\".41\" stop-color=\"#4a8ee0\" stop-opacity=\".33\"/><stop offset=\"1\" stop-color=\"#17477f\" stop-opacity=\"0\"/></radialGradient><linearGradient id=\"belly\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#101736\" stop-opacity=\"1\"/><stop offset=\".35\" stop-color=\"#342f64\" stop-opacity=\"1\"/><stop offset=\".62\" stop-color=\"#554e8c\" stop-opacity=\"1\"/><stop offset=\".85\" stop-color=\"#303466\" stop-opacity=\"1\"/><stop offset=\"1\" stop-color=\"#6776ad\" stop-opacity=\"1\"/></linearGradient><linearGradient id=\"fold\" x2=\"1\" y2=\"0\"><stop offset=\"0\" stop-color=\"#b9bffe\" stop-opacity=\"1\"/><stop offset=\".25\" stop-color=\"#424989\" stop-opacity=\"1\"/><stop offset=\".5\" stop-color=\"#9d8bdf\" stop-opacity=\"1\"/><stop offset=\".73\" stop-color=\"#6d6dbc\" stop-opacity=\"1\"/><stop offset=\"1\" stop-color=\"#273f86\" stop-opacity=\"1\"/></linearGradient><linearGradient id=\"lip\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#d6f5ff\" stop-opacity=\"1\"/><stop offset=\".14\" stop-color=\"#6489b0\" stop-opacity=\"1\"/><stop offset=\".32\" stop-color=\"#2d486e\" stop-opacity=\"1\"/><stop offset=\".63\" stop-color=\"#152747\" stop-opacity=\"1\"/><stop offset=\"1\" stop-color=\"#0a1533\" stop-opacity=\"1\"/></linearGradient><linearGradient id=\"fin\" gradientUnits=\"userSpaceOnUse\" x1=\"466\" y1=\"230\" x2=\"412\" y2=\"304\"><stop offset=\"0\" stop-color=\"#87c9fc\" stop-opacity=\"1\"/><stop offset=\".18\" stop-color=\"#33588e\" stop-opacity=\"1\"/><stop offset=\".4\" stop-color=\"#132f57\" stop-opacity=\"1\"/><stop offset=\".61\" stop-color=\"#081e3b\" stop-opacity=\"1\"/><stop offset=\".79\" stop-color=\"#0c1a34\" stop-opacity=\"1\"/><stop offset=\".92\" stop-color=\"#5770ab\" stop-opacity=\"1\"/><stop offset=\"1\" stop-color=\"#c2cbfa\" stop-opacity=\"1\"/></linearGradient><linearGradient id=\"tail\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#86c6ff\" stop-opacity=\"1\"/><stop offset=\".09\" stop-color=\"#345888\" stop-opacity=\"1\"/><stop offset=\".32\" stop-color=\"#0d2549\" stop-opacity=\"1\"/><stop offset=\".68\" stop-color=\"#081832\" stop-opacity=\"1\"/><stop offset=\"1\" stop-color=\"#354f87\" stop-opacity=\"1\"/></linearGradient><radialGradient id=\"iris\" cx=\".5\" cy=\".4\" r=\".54\"><stop offset=\"0\" stop-color=\"#fff9da\" stop-opacity=\"1\"/><stop offset=\".36\" stop-color=\"#ffd388\" stop-opacity=\"1\"/><stop offset=\".72\" stop-color=\"#f2902a\" stop-opacity=\"1\"/><stop offset=\"1\" stop-color=\"#773710\" stop-opacity=\"1\"/></radialGradient><radialGradient id=\"shine\" cx=\".5\" cy=\".5\" r=\".5\"><stop offset=\"0\" stop-color=\"#bde8ff\" stop-opacity=\".87\"/><stop offset=\".55\" stop-color=\"#76b9ff\" stop-opacity=\".27\"/><stop offset=\"1\" stop-color=\"#5694e6\" stop-opacity=\"0\"/></radialGradient><radialGradient id=\"crown\" gradientUnits=\"userSpaceOnUse\" cx=\"0\" cy=\"0\" r=\"1\" gradientTransform=\"translate(138 127) rotate(-16) scale(148 34)\"><stop offset=\"0\" stop-color=\"#c4faff\" stop-opacity=\".87\"/><stop offset=\".38\" stop-color=\"#62b6ff\" stop-opacity=\".56\"/><stop offset=\"1\" stop-color=\"#2e8cfd\" stop-opacity=\"0\"/></radialGradient><radialGradient id=\"temple\" gradientUnits=\"userSpaceOnUse\" cx=\"0\" cy=\"0\" r=\"1\" gradientTransform=\"translate(233 164) rotate(0) scale(154 54)\"><stop offset=\"0\" stop-color=\"#020f27\" stop-opacity=\".88\"/><stop offset=\".53\" stop-color=\"#071438\" stop-opacity=\".53\"/><stop offset=\"1\" stop-color=\"#0a2b56\" stop-opacity=\"0\"/></radialGradient><radialGradient id=\"ridge\" gradientUnits=\"userSpaceOnUse\" cx=\"0\" cy=\"0\" r=\"1\" gradientTransform=\"translate(414 148) rotate(16) scale(196 28)\"><stop offset=\"0\" stop-color=\"#508de5\" stop-opacity=\".7\"/><stop offset=\"1\" stop-color=\"#419aef\" stop-opacity=\"0\"/></radialGradient><radialGradient id=\"caudal\" gradientUnits=\"userSpaceOnUse\" cx=\"0\" cy=\"0\" r=\"1\" gradientTransform=\"translate(653 88) rotate(-55) scale(74 20)\"><stop offset=\"0\" stop-color=\"#7bcaff\" stop-opacity=\".78\"/><stop offset=\"1\" stop-color=\"#2681e9\" stop-opacity=\"0\"/></radialGradient><radialGradient id=\"under\" gradientUnits=\"userSpaceOnUse\" cx=\"0\" cy=\"0\" r=\"1\" gradientTransform=\"translate(335 225) rotate(7) scale(182 45)\"><stop offset=\"0\" stop-color=\"#08132d\" stop-opacity=\".91\"/><stop offset=\".5\" stop-color=\"#0b1842\" stop-opacity=\".47\"/><stop offset=\"1\" stop-color=\"#131d49\" stop-opacity=\"0\"/></radialGradient><radialGradient id=\"curve\" gradientUnits=\"userSpaceOnUse\" cx=\"0\" cy=\"0\" r=\"1\" gradientTransform=\"translate(245 256) rotate(12) scale(178 38)\"><stop offset=\"0\" stop-color=\"#b8b2ff\" stop-opacity=\".32\"/><stop offset=\"1\" stop-color=\"#837fff\" stop-opacity=\"0\"/></radialGradient><radialGradient id=\"chin\" gradientUnits=\"userSpaceOnUse\" cx=\"0\" cy=\"0\" r=\"1\" gradientTransform=\"translate(126 185) rotate(2) scale(120 14)\"><stop offset=\"0\" stop-color=\"#bce3ff\" stop-opacity=\".67\"/><stop offset=\"1\" stop-color=\"#5aaaf7\" stop-opacity=\"0\"/></radialGradient><radialGradient id=\"chinBase\" gradientUnits=\"userSpaceOnUse\" cx=\"0\" cy=\"0\" r=\"1\" gradientTransform=\"translate(202 206) rotate(5) scale(139 17)\"><stop offset=\"0\" stop-color=\"#071638\" stop-opacity=\".86\"/><stop offset=\"1\" stop-color=\"#0d1732\" stop-opacity=\"0\"/></radialGradient><radialGradient id=\"leading\" gradientUnits=\"userSpaceOnUse\" cx=\"0\" cy=\"0\" r=\"1\" gradientTransform=\"translate(408 217) rotate(25) scale(93 22)\"><stop offset=\"0\" stop-color=\"#86ceff\" stop-opacity=\".76\"/><stop offset=\".5\" stop-color=\"#4d96fa\" stop-opacity=\".37\"/><stop offset=\"1\" stop-color=\"#5b84ff\" stop-opacity=\"0\"/></radialGradient><radialGradient id=\"blade\" gradientUnits=\"userSpaceOnUse\" cx=\"0\" cy=\"0\" r=\"1\" gradientTransform=\"translate(484 310) rotate(17) scale(113 24)\"><stop offset=\"0\" stop-color=\"#9b9eff\" stop-opacity=\".43\"/><stop offset=\"1\" stop-color=\"#8077ee\" stop-opacity=\"0\"/></radialGradient><radialGradient id=\"depth\" gradientUnits=\"userSpaceOnUse\" cx=\"0\" cy=\"0\" r=\"1\" gradientTransform=\"translate(439 266) rotate(34) scale(108 27)\"><stop offset=\"0\" stop-color=\"#030e27\" stop-opacity=\".8\"/><stop offset=\"1\" stop-color=\"#092451\" stop-opacity=\"0\"/></radialGradient><radialGradient id=\"orbit\" gradientUnits=\"userSpaceOnUse\" cx=\"0\" cy=\"0\" r=\"1\" gradientTransform=\"translate(300 173) rotate(-7) scale(39 16)\"><stop offset=\"0\" stop-color=\"#020a20\" stop-opacity=\"1\"/><stop offset=\".53\" stop-color=\"#031026\" stop-opacity=\".83\"/><stop offset=\"1\" stop-color=\"#061a35\" stop-opacity=\"0\"/></radialGradient><radialGradient id=\"warm\" gradientUnits=\"userSpaceOnUse\" cx=\"0\" cy=\"0\" r=\"1\" gradientTransform=\"translate(300 172) rotate(-12) scale(13 9)\"><stop offset=\"0\" stop-color=\"#ffad35\" stop-opacity=\".95\"/><stop offset=\".42\" stop-color=\"#f7880b\" stop-opacity=\".51\"/><stop offset=\"1\" stop-color=\"#e07413\" stop-opacity=\"0\"/></radialGradient><linearGradient id=\"silk\" x2=\"1\" y2=\"0\"><stop offset=\"0\" stop-color=\"#d1f6ff\" stop-opacity=\"0\"/><stop offset=\".2\" stop-color=\"#d8fbff\" stop-opacity=\".98\"/><stop offset=\".59\" stop-color=\"#6bbfff\" stop-opacity=\".72\"/><stop offset=\"1\" stop-color=\"#657fff\" stop-opacity=\"0\"/></linearGradient><linearGradient id=\"cool\" x2=\"1\" y2=\"0\"><stop offset=\"0\" stop-color=\"#2b7fee\" stop-opacity=\"0\"/><stop offset=\".39\" stop-color=\"#00edff\" stop-opacity=\".92\"/><stop offset=\".7\" stop-color=\"#9cdcff\" stop-opacity=\".7\"/><stop offset=\"1\" stop-color=\"#2f93ff\" stop-opacity=\"0\"/></linearGradient><filter id=\"blur\" x=\"-60%\" y=\"-120%\" width=\"220%\" height=\"340%\" color-interpolation-filters=\"sRGB\"><feGaussianBlur stdDeviation=\"2.4\"/></filter></defs><g id=\"far-fin\"><path d=\"M197 278 Q227 326 282 336 Q324 342 299 324 L270 287Z\" fill=\"url(#tail)\" stroke=\"#4474ac\" stroke-width=\"0.8\" opacity=\"1\" />\n</g><g id=\"dorsal\"><path d=\"M400 143 C461 160 488 126 523 135 Q531 137 525 141 C511 155 547 171 577 161 L510 190Z\" fill=\"url(#tail)\" stroke=\"#476899\" stroke-width=\"0.8\" opacity=\"1\" />\n<path d=\"M428 149 C460 154 487 132 514 134\" fill=\"none\" stroke=\"#88c0fa\" stroke-width=\"1\" opacity=\"0.84\" />\n</g><g id=\"far-fluke\"><path d=\"M632 98 C596 84 578 121 555 104 Q550 102 558 115 C576 148 609 132 620 149 L636 141Z\" fill=\"url(#tail)\" stroke=\"#436ba3\" stroke-width=\"1\" opacity=\"1\" />\n</g><g id=\"body\"><path d=\"M60 190 C49 149 96 128 140 112 Q156 111 168 104 Q185 104 198 100 Q209 99 222 100 Q238 95 250 99 L292 104 C358 120 417 160 518 167 C557 171 625 154 622 125 C621 61 685 80 682 47 Q681 43 688 46 C711 57 697 95 680 109 C666 123 653 127 646 164 C640 203 610 230 571 258 C509 307 350 312 223 288 Q133 266 65 199Z\" fill=\"url(#skin)\" stroke=\"#1d3c6b\" stroke-width=\"1.25\" opacity=\"1\" />\n<path d=\"M60 190 C49 149 96 128 140 112 Q156 111 168 104 Q185 104 198 100 Q209 99 222 100 Q238 95 250 99 L292 104 C358 120 417 160 518 167 C557 171 625 154 622 125 C621 61 685 80 682 47 Q681 43 688 46 C711 57 697 95 680 109 C666 123 653 127 646 164 C640 203 610 230 571 258 C509 307 350 312 223 288 Q133 266 65 199Z\" fill=\"url(#dome)\" stroke=\"none\" stroke-width=\"1\" opacity=\"1\" />\n<path d=\"M60 190 C49 149 96 128 140 112 Q156 111 168 104 Q185 104 198 100 Q209 99 222 100 Q238 95 250 99 L292 104 C358 120 417 160 518 167 C557 171 625 154 622 125 C621 61 685 80 682 47 Q681 43 688 46 C711 57 697 95 680 109 C666 123 653 127 646 164 C640 203 610 230 571 258 C509 307 350 312 223 288 Q133 266 65 199Z\" fill=\"url(#crown)\" stroke=\"none\" stroke-width=\"1\" opacity=\"1\" />\n<path d=\"M60 190 C49 149 96 128 140 112 Q156 111 168 104 Q185 104 198 100 Q209 99 222 100 Q238 95 250 99 L292 104 C358 120 417 160 518 167 C557 171 625 154 622 125 C621 61 685 80 682 47 Q681 43 688 46 C711 57 697 95 680 109 C666 123 653 127 646 164 C640 203 610 230 571 258 C509 307 350 312 223 288 Q133 266 65 199Z\" fill=\"url(#temple)\" stroke=\"none\" stroke-width=\"1\" opacity=\"1\" />\n<path d=\"M60 190 C49 149 96 128 140 112 Q156 111 168 104 Q185 104 198 100 Q209 99 222 100 Q238 95 250 99 L292 104 C358 120 417 160 518 167 C557 171 625 154 622 125 C621 61 685 80 682 47 Q681 43 688 46 C711 57 697 95 680 109 C666 123 653 127 646 164 C640 203 610 230 571 258 C509 307 350 312 223 288 Q133 266 65 199Z\" fill=\"url(#ridge)\" stroke=\"none\" stroke-width=\"1\" opacity=\"1\" />\n<path d=\"M60 190 C49 149 96 128 140 112 Q156 111 168 104 Q185 104 198 100 Q209 99 222 100 Q238 95 250 99 L292 104 C358 120 417 160 518 167 C557 171 625 154 622 125 C621 61 685 80 682 47 Q681 43 688 46 C711 57 697 95 680 109 C666 123 653 127 646 164 C640 203 610 230 571 258 C509 307 350 312 223 288 Q133 266 65 199Z\" fill=\"url(#caudal)\" stroke=\"none\" stroke-width=\"1\" opacity=\"1\" />\n<path d=\"M60 190 C49 149 96 128 140 112 Q156 111 168 104 Q185 104 198 100 Q209 99 222 100 Q238 95 250 99 L292 104 C358 120 417 160 518 167 C557 171 625 154 622 125 C621 61 685 80 682 47 Q681 43 688 46 C711 57 697 95 680 109 C666 123 653 127 646 164 C640 203 610 230 571 258 C509 307 350 312 223 288 Q133 266 65 199Z\" fill=\"url(#orbit)\" stroke=\"none\" stroke-width=\"1\" opacity=\"1\" />\n<path d=\"M64 164 Q102 109 211 103 Q117 115 64 164\" fill=\"url(#silk)\" stroke=\"none\" stroke-width=\"1\" opacity=\"1\" />\n<path d=\"M109 138 Q181 94 286 111 Q196 101 109 138\" fill=\"url(#silk)\" stroke=\"none\" stroke-width=\"1\" opacity=\"1\" />\n<path d=\"M168 125 C234 103 279 119 332 129 C278 123 241 108 168 125\" fill=\"url(#silk)\" stroke=\"none\" stroke-width=\"1\" opacity=\"0.41\" />\n<path d=\"M309 111 C407 140 481 192 604 152 Q495 198 309 111\" fill=\"url(#silk)\" stroke=\"none\" stroke-width=\"1\" opacity=\"0.34\" />\n<path d=\"M628 104 C636 77 676 76 682 55 C675 81 646 72 628 104\" fill=\"url(#silk)\" stroke=\"none\" stroke-width=\"1\" opacity=\"1\" />\n<path d=\"M648 140 Q651 117 670 104 Q692 88 695 65\" fill=\"none\" stroke=\"url(#cool)\" stroke-width=\"1.1\" opacity=\"0.65\" />\n<path d=\"M60 187 C70 129 148 105 232 102 C303 98 363 142 462 163 C369 152 310 120 246 120 Q129 121 60 187\" fill=\"url(#shine)\" stroke=\"none\" stroke-width=\"1\" opacity=\"0.42\" filter=\"url(#blur)\"/>\n<path d=\"M62 164 C80 122 182 103 220 102\" fill=\"none\" stroke=\"#329bff\" stroke-width=\"3.4\" opacity=\"0.4425\" filter=\"url(#blur)\"/>\n<path d=\"M62 164 C80 122 182 103 220 102\" fill=\"none\" stroke=\"#329bff\" stroke-width=\"1.6575\" opacity=\"0.6375\" />\n<path d=\"M62 164 C80 122 182 103 220 102\" fill=\"none\" stroke=\"#d9ffff\" stroke-width=\"0.5355\" opacity=\"0.75\" />\n<path d=\"M58 179 C62 134 153 104 222 102 Q264 97 310 110\" fill=\"none\" stroke=\"#91d6ff\" stroke-width=\"1.7\" opacity=\"0.85\" />\n<path d=\"M76 154 Q135 110 236 107 M94 151 Q168 109 268 110 M140 138 Q198 114 254 117\" fill=\"none\" stroke=\"#81b7f6\" stroke-width=\"0.72\" opacity=\"0.38\" />\n<path d=\"M285 104 C359 120 437 170 539 168 C585 165 624 149 623 126\" fill=\"none\" stroke=\"#8cc3ff\" stroke-width=\"1.35\" opacity=\"0.67\" />\n<path d=\"M554 166 Q624 155 623 124 C622 66 680 81 682 48\" fill=\"none\" stroke=\"#459bff\" stroke-width=\"3.4\" opacity=\"0.5015\" filter=\"url(#blur)\"/>\n<path d=\"M554 166 Q624 155 623 124 C622 66 680 81 682 48\" fill=\"none\" stroke=\"#459bff\" stroke-width=\"1.6575\" opacity=\"0.7224999999999999\" />\n<path d=\"M554 166 Q624 155 623 124 C622 66 680 81 682 48\" fill=\"none\" stroke=\"#d9ffff\" stroke-width=\"0.5355\" opacity=\"0.85\" />\n<path d=\"M646 163 C653 119 694 113 698 72\" fill=\"none\" stroke=\"#7c87eb\" stroke-width=\"1.45\" opacity=\"0.84\" />\n</g><g id=\"pouch\"><path d=\"M66,199C151,202,240,217,310,229,453,254,589,256,646,159C635 223 581 257 545 275 C496 302 390 309 285 302 C170 295 116 247 66 199Z\" fill=\"url(#belly)\" stroke=\"none\" stroke-width=\"1\" opacity=\"1\" />\n<path d=\"M201,195C266,221,260,227,310,229,453,254,588,256,642,166\" fill=\"none\" stroke=\"#151c44\" stroke-width=\"3.3\" opacity=\"0.57\" />\n<path d=\"M201,194C266,221,260,226,310,228,453,253,588,255,642,166\" fill=\"none\" stroke=\"url(#fold)\" stroke-width=\"1.55\" opacity=\"0.93\" />\n<path d=\"M192.2,195.26666666666668C257.2,223.86666666666667,256.8,232.26666666666668,313.4,234.07,457.53,257.2,587,257.8,641.8177777777778,169.8\" fill=\"none\" stroke=\"#151c44\" stroke-width=\"3.3\" opacity=\"0.57\" />\n<path d=\"M192.2,194.26666666666668C257.2,223.86666666666667,256.8,231.26666666666668,313.4,233.07,457.53,256.2,587,256.8,641.8177777777778,169.8\" fill=\"none\" stroke=\"url(#fold)\" stroke-width=\"1.55\" opacity=\"0.93\" />\n<path d=\"M183.4,195.53333333333333C248.4,226.73333333333332,253.6,237.53333333333333,316.8,239.13,462.07,260.4,586,259.6,641.2711111111112,173.6\" fill=\"none\" stroke=\"#151c44\" stroke-width=\"3.3\" opacity=\"0.57\" />\n<path d=\"M183.4,194.53333333333333C248.4,226.73333333333332,253.6,236.53333333333333,316.8,238.13,462.07,259.4,586,258.6,641.2711111111112,173.6\" fill=\"none\" stroke=\"url(#fold)\" stroke-width=\"1.55\" opacity=\"0.93\" />\n<path d=\"M174.6,195.8C239.6,229.6,250.4,242.8,320.2,244.2,466.6,263.6,585,261.4,640.36,177.4\" fill=\"none\" stroke=\"#151c44\" stroke-width=\"3.3\" opacity=\"0.57\" />\n<path d=\"M174.6,194.8C239.6,229.6,250.4,241.8,320.2,243.2,466.6,262.6,585,260.4,640.36,177.4\" fill=\"none\" stroke=\"url(#fold)\" stroke-width=\"1.55\" opacity=\"0.93\" />\n<path d=\"M165.8,196.06666666666666C230.8,232.46666666666667,247.2,248.06666666666666,323.6,249.27,471.13,266.8,584,263.2,639.0844444444444,181.2\" fill=\"none\" stroke=\"#151c44\" stroke-width=\"3.3\" opacity=\"0.57\" />\n<path d=\"M165.8,195.06666666666666C230.8,232.46666666666667,247.2,247.06666666666666,323.6,248.27,471.13,265.8,584,262.2,639.0844444444444,181.2\" fill=\"none\" stroke=\"url(#fold)\" stroke-width=\"1.55\" opacity=\"0.93\" />\n<path d=\"M157,196.33333333333334C222,235.33333333333334,244,253.33333333333334,327,254.33,475.67,270,583,265,637.4444444444445,185\" fill=\"none\" stroke=\"#151c44\" stroke-width=\"3.3\" opacity=\"0.57\" />\n<path d=\"M157,195.33333333333334C222,235.33333333333334,244,252.33333333333334,327,253.33,475.67,269,583,264,637.4444444444445,185\" fill=\"none\" stroke=\"url(#fold)\" stroke-width=\"1.55\" opacity=\"0.93\" />\n<path d=\"M148.2,196.6C213.2,238.2,240.8,258.6,330.4,259.4,480.2,273.2,582,266.8,635.44,188.8\" fill=\"none\" stroke=\"#151c44\" stroke-width=\"3.3\" opacity=\"0.57\" />\n<path d=\"M148.2,195.6C213.2,238.2,240.8,257.6,330.4,258.4,480.2,272.2,582,265.8,635.44,188.8\" fill=\"none\" stroke=\"url(#fold)\" stroke-width=\"1.55\" opacity=\"0.93\" />\n<path d=\"M139.4,196.86666666666667C204.4,241.06666666666666,237.6,263.8666666666667,333.8,264.47,484.73,276.4,581,268.6,633.0711111111111,192.6\" fill=\"none\" stroke=\"#151c44\" stroke-width=\"3.3\" opacity=\"0.57\" />\n<path d=\"M139.4,195.86666666666667C204.4,241.06666666666666,237.6,262.8666666666667,333.8,263.47,484.73,275.4,581,267.6,633.0711111111111,192.6\" fill=\"none\" stroke=\"url(#fold)\" stroke-width=\"1.55\" opacity=\"0.93\" />\n<path d=\"M130.6,197.13333333333333C195.6,243.93333333333334,234.4,269.1333333333333,337.2,269.53,489.27,279.6,580,270.4,630.3377777777778,196.4\" fill=\"none\" stroke=\"#151c44\" stroke-width=\"3.3\" opacity=\"0.57\" />\n<path d=\"M130.6,196.13333333333333C195.6,243.93333333333334,234.4,268.1333333333333,337.2,268.53,489.27,278.6,580,269.4,630.3377777777778,196.4\" fill=\"none\" stroke=\"url(#fold)\" stroke-width=\"1.55\" opacity=\"0.93\" />\n<path d=\"M121.8,197.4C186.8,246.8,231.2,274.4,340.6,274.6,493.8,282.8,579,272.2,627.24,200.2\" fill=\"none\" stroke=\"#151c44\" stroke-width=\"3.3\" opacity=\"0.57\" />\n<path d=\"M121.8,196.4C186.8,246.8,231.2,273.4,340.6,273.6,493.8,281.8,579,271.2,627.24,200.2\" fill=\"none\" stroke=\"url(#fold)\" stroke-width=\"1.55\" opacity=\"0.93\" />\n<path d=\"M113,197.66666666666666C178,249.66666666666666,228,279.6666666666667,344,279.67,498.33,286,578,274,623.7777777777778,204\" fill=\"none\" stroke=\"#151c44\" stroke-width=\"3.3\" opacity=\"0.57\" />\n<path d=\"M113,196.66666666666666C178,249.66666666666666,228,278.6666666666667,344,278.67,498.33,285,578,273,623.7777777777778,204\" fill=\"none\" stroke=\"url(#fold)\" stroke-width=\"1.55\" opacity=\"0.93\" />\n<path d=\"M104.2,197.93333333333334C169.2,252.53333333333333,224.8,284.93333333333334,347.4,284.73,502.87,289.2,577,275.8,619.9511111111111,207.8\" fill=\"none\" stroke=\"#151c44\" stroke-width=\"3.3\" opacity=\"0.57\" />\n<path d=\"M104.2,196.93333333333334C169.2,252.53333333333333,224.8,283.93333333333334,347.4,283.73,502.87,288.2,577,274.8,619.9511111111111,207.8\" fill=\"none\" stroke=\"url(#fold)\" stroke-width=\"1.55\" opacity=\"0.93\" />\n<path d=\"M95.39999999999999,198.2C160.39999999999998,255.4,221.6,290.2,350.8,289.8,507.4,292.4,576,277.6,615.76,211.6\" fill=\"none\" stroke=\"#151c44\" stroke-width=\"3.3\" opacity=\"0.57\" />\n<path d=\"M95.39999999999999,197.2C160.39999999999998,255.4,221.6,289.2,350.8,288.8,507.4,291.4,576,276.6,615.76,211.6\" fill=\"none\" stroke=\"url(#fold)\" stroke-width=\"1.55\" opacity=\"0.93\" />\n<path d=\"M86.6,198.46666666666667C151.6,258.26666666666665,218.4,295.4666666666667,354.2,294.87,511.93,295.6,575,279.4,611.2044444444444,215.4\" fill=\"none\" stroke=\"#151c44\" stroke-width=\"3.3\" opacity=\"0.57\" />\n<path d=\"M86.6,197.46666666666667C151.6,258.26666666666665,218.4,294.4666666666667,354.2,293.87,511.93,294.6,575,278.4,611.2044444444444,215.4\" fill=\"none\" stroke=\"url(#fold)\" stroke-width=\"1.55\" opacity=\"0.93\" />\n<path d=\"M77.8,198.73333333333332C142.8,261.1333333333333,215.2,300.73333333333335,357.6,299.93,516.47,298.8,574,281.2,606.2844444444445,219.2\" fill=\"none\" stroke=\"#151c44\" stroke-width=\"3.3\" opacity=\"0.57\" />\n<path d=\"M77.8,197.73333333333332C142.8,261.1333333333333,215.2,299.73333333333335,357.6,298.93,516.47,297.8,574,280.2,606.2844444444445,219.2\" fill=\"none\" stroke=\"url(#fold)\" stroke-width=\"1.55\" opacity=\"0.93\" />\n</g><g id=\"mantle\"><path d=\"M66,199C151,202,240,217,310,229,453,254,589,256,646,159C635 223 581 257 545 275 C496 302 390 309 285 302 C170 295 116 247 66 199Z\" fill=\"url(#under)\" stroke=\"none\" stroke-width=\"1\" opacity=\"1\" />\n<path d=\"M66,199C151,202,240,217,310,229,453,254,589,256,646,159C635 223 581 257 545 275 C496 302 390 309 285 302 C170 295 116 247 66 199Z\" fill=\"url(#curve)\" stroke=\"none\" stroke-width=\"1\" opacity=\"1\" />\n<path d=\"M177 277 C245 304 346 310 429 299\" fill=\"none\" stroke=\"url(#silk)\" stroke-width=\"1.3\" opacity=\"0.8\" />\n</g><g id=\"jaw\"><path d=\"M60 190 C68 162 215 160 274 176 C312 185 306 208 342 194 L348 211 C323 233 280 202 201 201 L63 196Z\" fill=\"#050f29\" stroke=\"none\" stroke-width=\"1\" opacity=\"1\" />\n<path d=\"M62 192 C66 174 158 177 212 184 Q263 189 315 209 Q332 212 348 197 L362 220 Q342 241 300 227 C216 203 147 205 70 202 Q62 199 62 192Z\" fill=\"url(#lip)\" stroke=\"none\" stroke-width=\"1\" opacity=\"1\" />\n<path d=\"M62 192 C66 174 158 177 212 184 Q263 189 315 209 Q332 212 348 197 L362 220 Q342 241 300 227 C216 203 147 205 70 202 Q62 199 62 192Z\" fill=\"url(#chin)\" stroke=\"none\" stroke-width=\"1\" opacity=\"1\" />\n<path d=\"M62 192 C66 174 158 177 212 184 Q263 189 315 209 Q332 212 348 197 L362 220 Q342 241 300 227 C216 203 147 205 70 202 Q62 199 62 192Z\" fill=\"url(#chinBase)\" stroke=\"none\" stroke-width=\"1\" opacity=\"1\" />\n<path d=\"M66 193 C92 179 205 189 288 206 C220 196 109 179 66 193\" fill=\"url(#silk)\" stroke=\"none\" stroke-width=\"1\" opacity=\"1\" />\n<path d=\"M74 201 C170 204 222 209 310 229\" fill=\"none\" stroke=\"url(#silk)\" stroke-width=\"0.96\" opacity=\"0.81\" />\n<path d=\"M63 190 C72 175 161 178 210 184 C264 189 299 205 316 209 Q330 210 340 204\" fill=\"none\" stroke=\"#69c5ff\" stroke-width=\"4.72\" opacity=\"0.5428\" filter=\"url(#blur)\"/>\n<path d=\"M63 190 C72 175 161 178 210 184 C264 189 299 205 316 209 Q330 210 340 204\" fill=\"none\" stroke=\"#69c5ff\" stroke-width=\"2.3009999999999997\" opacity=\"0.782\" />\n<path d=\"M63 190 C72 175 161 178 210 184 C264 189 299 205 316 209 Q330 210 340 204\" fill=\"none\" stroke=\"#d9ffff\" stroke-width=\"0.7434\" opacity=\"0.92\" />\n<path d=\"M71 195 C145 184 234 198 312 220\" fill=\"none\" stroke=\"#80bcf0\" stroke-width=\"0.7\" opacity=\"0.45\" />\n</g><g id=\"eye\"><path d=\"M245 172 C279 176 289 147 337 165 Q353 173 336 170 C303 168 314 201 245 172\" fill=\"url(#orbit)\" stroke=\"none\" stroke-width=\"1\" opacity=\"1\" />\n<path d=\"M259 169 Q298 143 337 164 Q305 151 259 169\" fill=\"url(#silk)\" stroke=\"none\" stroke-width=\"1\" opacity=\"0.42\" />\n<path d=\"M253 174 C288 175 294 197 322 174\" fill=\"none\" stroke=\"#355580\" stroke-width=\"0.82\" opacity=\"0.7\" />\n<path d=\"M249 176 C288 178 294 200 327 176\" fill=\"none\" stroke=\"#355580\" stroke-width=\"0.82\" opacity=\"0.7\" />\n<path d=\"M245 178 C288 181 294 203 332 178\" fill=\"none\" stroke=\"#355580\" stroke-width=\"0.82\" opacity=\"0.7\" />\n<path d=\"M241 180 C288 184 294 206 337 180\" fill=\"none\" stroke=\"#355580\" stroke-width=\"0.82\" opacity=\"0.7\" />\n<path d=\"M281 174 Q300 185 316 174\" fill=\"none\" stroke=\"url(#silk)\" stroke-width=\"0.8\" opacity=\"0.53\" />\n<path d=\"M281 174 Q296 164 319 168 C307 168 302 184 281 174\" fill=\"#020b20\" stroke=\"none\" stroke-width=\"1\" opacity=\"1\" />\n<path d=\"M281 173 Q296 164 315 168 Q297 168 281 173\" fill=\"url(#silk)\" stroke=\"none\" stroke-width=\"1\" opacity=\"1\" />\n<ellipse cx=\"300\" cy=\"172\" rx=\"14\" ry=\"10\" fill=\"url(#warm)\"/><circle cx=\"299.6\" cy=\"172.2\" r=\"4.25\" fill=\"url(#iris)\"/><circle cx=\"299.7\" cy=\"172\" r=\"2.55\" fill=\"#041328\"/><circle cx=\"300.8\" cy=\"170.9\" r=\"1.02\" fill=\"white\"/><path d=\"M273 173 Q298 157 324 169 Q303 164 273 175\" fill=\"#051127\" stroke=\"none\" stroke-width=\"1\" opacity=\"1\" />\n<path d=\"M286 172 Q300 166 313 168\" fill=\"none\" stroke=\"#ffcd88\" stroke-width=\"0.83\" opacity=\"1\" />\n<path d=\"M290 176 Q301 181 311 171\" fill=\"none\" stroke=\"url(#silk)\" stroke-width=\"0.76\" opacity=\"0.81\" />\n</g><g id=\"circuits\"><path d=\"M65 177 Q112 167 204 165 L222 158 270 162 Q306 142 340 155 L366 163\" fill=\"none\" stroke=\"#4590ff\" stroke-width=\"3.48\" opacity=\"0.59\" filter=\"url(#blur)\"/>\n<path d=\"M65 177 Q112 167 204 165 L222 158 270 162 Q306 142 340 155 L366 163\" fill=\"none\" stroke=\"#4590ff\" stroke-width=\"1.6965\" opacity=\"0.85\" />\n<path d=\"M65 177 Q112 167 204 165 L222 158 270 162 Q306 142 340 155 L366 163\" fill=\"none\" stroke=\"#d9ffff\" stroke-width=\"0.5481\" opacity=\"1\" />\n<path d=\"M317 197 L332 194 360 175 405 177 M338 201 L361 183 436 187 468 210 539 209 550 198 574 192 581 184 606 171 Q632 156 637 128 C643 92 687 94 692 58\" fill=\"none\" stroke=\"#00c9ff\" stroke-width=\"4.92\" opacity=\"0.59\" filter=\"url(#blur)\"/>\n<path d=\"M317 197 L332 194 360 175 405 177 M338 201 L361 183 436 187 468 210 539 209 550 198 574 192 581 184 606 171 Q632 156 637 128 C643 92 687 94 692 58\" fill=\"none\" stroke=\"#00c9ff\" stroke-width=\"2.3985\" opacity=\"0.85\" />\n<path d=\"M317 197 L332 194 360 175 405 177 M338 201 L361 183 436 187 468 210 539 209 550 198 574 192 581 184 606 171 Q632 156 637 128 C643 92 687 94 692 58\" fill=\"none\" stroke=\"#d9ffff\" stroke-width=\"0.7749\" opacity=\"1\" />\n<path d=\"M386 196 L429 199 451 216 M480 219 L516 222 548 217 560 205 592 191 607 183\" fill=\"none\" stroke=\"#189cff\" stroke-width=\"3.32\" opacity=\"0.59\" filter=\"url(#blur)\"/>\n<path d=\"M386 196 L429 199 451 216 M480 219 L516 222 548 217 560 205 592 191 607 183\" fill=\"none\" stroke=\"#189cff\" stroke-width=\"1.6184999999999998\" opacity=\"0.85\" />\n<path d=\"M386 196 L429 199 451 216 M480 219 L516 222 548 217 560 205 592 191 607 183\" fill=\"none\" stroke=\"#d9ffff\" stroke-width=\"0.5229\" opacity=\"1\" />\n</g><g id=\"near-fin\"><path d=\"M342 209 C353 178 431 207 494 269 C530 305 565 315 569 324 C573 335 506 340 445 303 C380 269 385 246 356 229 Q337 220 342 209Z\" fill=\"url(#fin)\" stroke=\"#30568b\" stroke-width=\"1\" opacity=\"1\" />\n<path d=\"M342 209 C353 178 431 207 494 269 C530 305 565 315 569 324 C573 335 506 340 445 303 C380 269 385 246 356 229 Q337 220 342 209Z\" fill=\"url(#leading)\" stroke=\"none\" stroke-width=\"1\" opacity=\"1\" />\n<path d=\"M342 209 C353 178 431 207 494 269 C530 305 565 315 569 324 C573 335 506 340 445 303 C380 269 385 246 356 229 Q337 220 342 209Z\" fill=\"url(#depth)\" stroke=\"none\" stroke-width=\"1\" opacity=\"1\" />\n<path d=\"M342 209 C353 178 431 207 494 269 C530 305 565 315 569 324 C573 335 506 340 445 303 C380 269 385 246 356 229 Q337 220 342 209Z\" fill=\"url(#blade)\" stroke=\"none\" stroke-width=\"1\" opacity=\"1\" />\n<path d=\"M348 204 C367 183 417 209 458 237 C411 209 372 190 348 204\" fill=\"url(#silk)\" stroke=\"none\" stroke-width=\"1\" opacity=\"1\" />\n<path d=\"M365 203 Q405 203 453 245 Q400 208 365 203\" fill=\"url(#silk)\" stroke=\"none\" stroke-width=\"1\" opacity=\"0.52\" />\n<path d=\"M376 242 Q426 304 510 324\" fill=\"none\" stroke=\"url(#silk)\" stroke-width=\"1.3\" opacity=\"0.77\" />\n<path d=\"M442 246 Q481 276 519 301\" fill=\"none\" stroke=\"url(#cool)\" stroke-width=\"0.8\" opacity=\"0.43\" />\n<path d=\"M357 198 C389 188 445 224 477 254\" fill=\"none\" stroke=\"#1996ff\" stroke-width=\"3.24\" opacity=\"0.5605\" filter=\"url(#blur)\"/>\n<path d=\"M357 198 C389 188 445 224 477 254\" fill=\"none\" stroke=\"#1996ff\" stroke-width=\"1.5795000000000001\" opacity=\"0.8075\" />\n<path d=\"M357 198 C389 188 445 224 477 254\" fill=\"none\" stroke=\"#d9ffff\" stroke-width=\"0.5103000000000001\" opacity=\"0.95\" />\n<path d=\"M342 210 C357 177 438 214 494 269 Q531 303 560 317\" fill=\"none\" stroke=\"#669ce9\" stroke-width=\"1.25\" opacity=\"0.84\" />\n<path d=\"M390 263 C427 309 508 340 563 329\" fill=\"none\" stroke=\"#8c8fff\" stroke-width=\"3.28\" opacity=\"0.5133\" filter=\"url(#blur)\"/>\n<path d=\"M390 263 C427 309 508 340 563 329\" fill=\"none\" stroke=\"#8c8fff\" stroke-width=\"1.599\" opacity=\"0.7394999999999999\" />\n<path d=\"M390 263 C427 309 508 340 563 329\" fill=\"none\" stroke=\"#d9ffff\" stroke-width=\"0.5166\" opacity=\"0.87\" />\n<path d=\"M353 214 Q389 191 483 266 M361 215 Q392 202 440 237\" fill=\"none\" stroke=\"#5b9dd9\" stroke-width=\"0.78\" opacity=\"0.41\" />\n</g></svg>";
// SVG coordinates. All animation phases close on the 24-second boundary.
const tau=2*Math.PI,round=x=>Math.round(x*100)/100
function phase(sec){
 const t=tau*((sec%24)/24),p=t*3-.29*Math.sin(t*3)
 const near=.112*Math.sin(2*t-.45)+.016*Math.sin(3*t-.2)
 const far=.141*Math.sin(2*t-1.42)+.029*Math.sin(t+.3)
 const lift=(u)=>.47+.53*Math.sin(p-.82*u+.28)
 const bend=.39*lift(1.13), c=Math.cos(bend),s=Math.sin(bend)
 const base=lift(.8)*37
 function move(x,y){
 if(x<=398)return [x,y]
 const k=Math.max(0,Math.min(1,(x-398)/235))
 const fluke=Math.max(0,Math.min(1,(163-y)/52))*Math.max(0,Math.min(1,(x-495)/50))
 const u=k+(1-k)*fluke
 const w=u*u*(3-2*u)*(1-.66*Math.max(0,Math.min(1,(y-205)/97)))
 const dx=x-613,dy=y-161
 return [x+w*((c-1)*dx-s*dy-12*lift(.86)),y+w*(base+s*dx+(c-1)*dy)+(1-w)*w*17*(lift(.13)-lift(.9))]
 }
 const offset=move(653,88)
 return {move,near:round(near*360/tau),far:round(far*360/tau),offset:'translate('+round(offset[0])+' '+round(offset[1])+') rotate('+round(-55+bend*360/tau)+') scale(74 20)'}
}
function prepare(d,dense=false){
 const parts=d.match(/[MLCQZ]|-?\d+(?:\.\d+)?/g),cmds=[]
 let i=0,op,prev
 function emit(type,points){
 const first=points[0],last=points[points.length-1]
 if(type!=='M'&&(dense||Math.max(first[0],last[0])>398)&&Math.hypot(last[0]-first[0],last[1]-first[1])>36){
 let row=points,l=[],r=[]
 while(row.length){l.push(row[0]);r.unshift(row[row.length-1]);row=row.slice(1).map(([x,y],j)=>[(x+row[j][0])/2,(y+row[j][1])/2])}
 emit(type,l);emit(type,r);return
 }
 cmds.push([type,...points.slice(1)])
 }
 while(i<parts.length){
 if(/[MLCQZ]/.test(parts[i]))op=parts[i++]
 if(op==='Z'){cmds.push(['Z']);continue}
 let pts=[prev]
 for(let j=0;j<({C:3,Q:2,M:1,L:1})[op];j++)pts.push([+parts[i++],+parts[i++]])
 emit(op,pts);prev=pts[pts.length-1];if(op==='M')op='L'
 }
 return m=>{let str='';for(const cmd of cmds){str+=cmd[0];for(let j=1;j<cmd.length;j++){let [x,y]=m.move(...cmd[j]);str+=round(x)+','+round(y)+' '}}return str}
}

function currents(time,angle,jaw,anchors){
 const n=round,r=i=>((Math.sin(i*53.73+8.9)*13751.61)%1+1)%1,d=i=>((Math.sin(i*17.112+6)*13511.31)%1+1)%1
 let held='',intake='',jets='',food=''
 const vec=p=>p.map(n).join(',')
 function trail(path,t,l,w,o){
 if(o<.01)return ''
 let line='M'+vec(path(t))
 for(let i=1;i<=5;i++)line+='L'+vec(path(Math.max(0,t-l*i/5)))
 return '<g opacity="'+n(o)+'"><path d="'+line+'" stroke="#16aceb" stroke-opacity=".15" stroke-width="'+n(w*4)+'"/><path d="'+line+'" stroke="#189edb" stroke-width="'+n(w)+'"/></g>'
 }
 function shrimp(x,y,i,opacity,caught){
 if(opacity<.01)return ''
 return '<g transform="translate('+n(x)+' '+n(y)+') rotate('+n(34*Math.sin(i+time*.8))+') scale('+n(.73+.52*r(i+90))+')" opacity="'+n(opacity)+'"><circle r="5" fill="#ffb332" opacity=".19"/><ellipse rx="3.1" ry="1.85" fill="'+(caught?'#ffbf4d':'#ed7725')+'"/><circle cx="-1" cy="-.5" r=".72" fill="#fff5bb"/></g>'
 }
 /* свободный планктон по расписанию не рисуется: на сайте он свой (whale.js); здесь только пойманный на ус */
 if(anchors.length&&time>4.4&&time<20){
 const vis=smooth(angle/17),tip=jaw(66,192)
 for(let i=0;i<884;i++){
 const k=i%820,f=i>=820,a=1+k*11%27,z=r(k+303)
 const start=f?6.63+5.25*(k+r(k+8))/64:4.4+7.86*(k+r(k))/820
 const t=(time-start)/(f?.49+.27*r(k+46):.38+.23*r(k+44))
 if(t<=0||(!f&&t>=1))continue
 // Hold each catch on its moving plate, then gather along the closing rack.
 const settle=16.65+1.04*r(k+53),release=Math.max(start+.49+.27*r(k+46)+.12,13.35+.85*r(k+702)),pr=f&&t>=1?smooth((time-release)/(settle-release)):0
 const transit=f?smooth((time-Math.max(settle,17.9+.35*r(k+63)))/.93):0
 const pos=a+(20.5+5.8*r(k+311)-a)*pr,b=Math.floor(pos)
 const depth=f?(.32+z*.61)*(1-pr)+(.055+.09*r(k+82))*pr:.52+z*.41
 const p=anchors[b](depth),q=anchors[b+1](depth)
 const X=(p[0]+(q[0]-p[0])*(pos-b))*(1-transit)+(310+7*r(k))*transit,Y=(p[1]+(q[1]-p[1])*(pos-b))*(1-transit)+(211+4*r(k+7))*transit-3*Math.sin(Math.PI*transit)
 const path=u=>{let v=f?u*(.28+.72*u):u;return [(-3+12*r(k+199))*(1-v)+X*v,(202+(tip[1]-200)*(.13+.62*z)+4*Math.sin(k+v*6+time*.52))*(1-v)+Y*v+12*Math.sin(v*Math.PI)]}
 if(!f)intake+=trail(path,t,k%4?.07:.21,.86+1.22*r(k+27),.74*vis*smooth(t*6)*smooth((1-t)*6)*smooth((start-4.4)/2.8)*smooth((12.35-start)/.65))
 else{
 const [x,y]=path(Math.min(1,t))
 if(t>=1&&t<1.46)food+='<circle cx="'+n(x)+'" cy="'+n(y)+'" r="'+n(3+17*(t-1))+'" stroke="#ffaf38" stroke-width="1.2" opacity="'+n(.82*(1-(t-1)/.46))+'"/>'
 if(t>=1&&t<1.46)food+='<path stroke="#ffce73" stroke-width="1.7" opacity="'+n(.8*(1-(t-1)/.46))+'" d="M'+[.16,.33,.5,.67,.84,.94].map(h=>vec(anchors[a](h))).join('L')+'"/>'
 const particle=shrimp(x,y,k,smooth(angle/4)*smooth(t*7)*(1-smooth((transit-.73)/.27)),t>=1)
 if(t>=1)held+=particle;else food+=particle
 }
 }
 }
 if(time>12.35&&time<23)for(let i=0;i<1482;i++){
 const front=i<42,back=i%9<3,start=front?12.35+.87*d(i):13.7+8.45*(i-42+d(i))/1440+(back?.11:0)
 const t=(time-start)/(front?.25+.15*d(i+744):.3+.3*d(i+744))
 if(t<=0||t>=1)continue
 const j=d(i+621),v=d(i+319),h=front?.025+.16*v:back?.81+.164*v:.36+.45*v
 const [x,y]=jaw(62+256*h,191-14*Math.sin(Math.PI*h)+16*h*h)
 const span=.79*(front?-85-70*j:back?110+128*j:62+122*j),spread=.78*(d(i+808)-(front?.44:.21))*(front?66:back?88:120)
 const path=u=>{const arc=Math.sin(Math.PI*u),w=back?Math.sin(6*u+9*v)*arc*7:0;return [x+span*u*(.54+.46*u)+w,y-(front?0:Math.min(1,angle/46)*(back?8:27)*d(i+514))+spread*u+arc*(front?-13:back?8:13)+w*.78]}
 jets+=trail(path,t,front?.28:.28+.25*v,(.54+.8*j)*(1+1.22*t),smooth(t*6)*smooth((1-t)*2.1)*(front?.85:.7*(.26+.74*Math.sin(Math.PI*(start-13.7)/8.65))*smooth((23.2-time)/1.7)))
 }
 if(held)food+='<g clip-path="url(#gate)">'+held+'</g>'
 return [intake,jets,'<g id="krill">'+food+'</g>']
}

const smooth=x=>(x=Math.max(0,Math.min(1,x)),x*x*(3-2*x))
const R=angle=>angle*Math.PI/180
const memo=new Map()
function plot(path,move){
 if(!memo.has(path))memo.set(path,prepare(path))
 return memo.get(path)({move})
}
function mapGroup(html,move){return html.replace(/ d="([^"]+)"/g,(_,d)=>' d="'+plot(d,move)+'"')}
const layers=Object.fromEntries([...svg.matchAll(/<g id="([^"]+)">([\s\S]*?)<\/g>/g)].map(m=>[m[1],m[2]]))
const defs=svg.slice(0,svg.indexOf('</defs>'))
const roof='M60 190 C67 171 165 174 214 181 C259 187 299 207 321 204 Q332 202 341 195'
const jawPlate=layers.jaw.slice(layers.jaw.indexOf('/>')+2)
function scene(time,angle=0,pouch=0,stage=4,filter=true,water=true,act=time){
 const m=phase(time),open=angle>0.00001
 let jaw=(x,y)=>[x,y],result=defs,jets='',krill=''
 const anchors=[]
 const groups={}
 for(let id in layers)groups[id]=id.endsWith('fin')?layers[id]:mapGroup(layers[id],m.move)
 let overlay='',extra='',neck='',opacity=1-smooth((angle-36)/19)
 if(open||pouch>0.00001){
 const mix=smooth(Math.max(angle/5,pouch/.14))
 if(mix<1)overlay='<g opacity="'+round(1-mix)+'">'+groups.body+groups.pouch+groups.mantle+groups.jaw+'</g>'
 const tilt=Math.tan(R(angle*.12)),c=Math.cos(R(angle*.88)),s=Math.sin(R(angle*.88))
 const head=(x,y)=>m.move(x,y-Math.max(0,309-x)*tilt)
 jaw=(x,y)=>{
 const f=Math.min(1,Math.max(0,(338-x)/47)),u=x-320,v=y-208+Math.max(0,y-180-.00047*(x-125)**2)*.34*s*f
 return [x+f*(u*(c-1)+v*s),y+f*(-u*s+v*(c-1))]
 }
 const upper=plot(roof,head)
 result+='<clipPath id="topClip"><path d="'+upper+' L360 229 L475 281 L780 330 V-20 H0 V160 Z"/></clipPath>'
 groups.body='<g clip-path="url(#topClip)">'+mapGroup(layers.body,head)+'</g>'
 groups.circuits=mapGroup(layers.circuits,head)
 const mouth=upper+' L364 220 L315 239 Q274 218 245 197 L72 '+round(191-247*tilt)+'Z'
 extra='<path fill="#102343" d="'+mouth+'"/><path d="'+upper+'" stroke="#63baf9" stroke-width="1.45"/>'
 groups.jaw=mapGroup(jawPlate,jaw)
 groups.pouch='';groups.mantle=''
 // POUCH
 const [jx,jy]=jaw(68,199)
 const fall=148*pouch
 const bottom=Math.max(jy+10+15*pouch,304+fall)
 const xmid=354+28*pouch
 const spread=bottom-jy
 const xy=(x,y)=>[x+(m.move(x,Math.min(y,208))[0]-x)*smooth((x-470)/155),y+(m.move(x,Math.min(y,208))[1]-Math.min(y,208))*smooth((x-470)/155)].map(round).join(',')
 const pt=(x,y)=>jaw(x,y).map(round).join(',')
 const n=round
 const belly='M'+pt(66,197)+' C'+pt(86,186)+' '+pt(211,199)+' '+pt(295,212)+' Q324 220 348 207 C'+xy(432,242)+' '+xy(593,253)+' '+xy(645,159)+' C'+xy(631,235+55*pouch)+' '+(xmid+134)+' '+n(bottom)+' '+xmid+' '+n(bottom)+' C'+n(jx+(xmid-jx)*.41)+' '+n(bottom)+' '+n(jx+Math.min(76,spread*.62))+' '+n(jy+Math.min(spread,.84*spread*(1-s)+7*s))+' '+pt(66,197)+'Z'
 result+='<clipPath id="bagClip"><path d="'+belly+'"/></clipPath>'
 groups.pouch='<path d="'+belly+'" fill="url(#belly)"/><g clip-path="url(#bagClip)">'
 for(let i=0;i<15;i++){
  const t=(i+1)/16,h=1-t,ax=68+143*h,ay=192+5*t
  const [x,y]=jaw(ax,ay),mid=233+9*s+(bottom-233-9*s)*t,xx=310+(xmid-310)*t
  const d='M'+n(x)+' '+n(y)+' C'+n(x+.29*(xx-x))+' '+n(y+(mid-y)*(.25+.52*t)-13*h)+' '+n(x+.64*(xx-x))+' '+n(mid-14*h)+' '+n(xx)+' '+n(mid)+' C'+xy(xx+110,mid+9*h)+' '+xy(599,226+54*t+45*t*pouch)+' '+xy(644-23*t*t,166+63*t)
  groups.pouch+='<path d="'+d+'" stroke="#131a49" stroke-width="'+n(3+2*pouch)+'"/><path d="'+d+'" transform="translate(0 -1)" stroke="url(#fold)" stroke-width="'+n(1.55+pouch*.5)+'"/>'
 }
 groups.pouch+='</g>'
 groups.mantle='<path d="'+belly+'" fill="url(#under)"/><path d="'+belly+'" fill="url(#curve)"/>'
 // BALEEN
 if(filter && stage>=6){
 const alpha=smooth(angle/14),extent=smooth(angle/65),clock=time*tau/24
 const lower=plot('M62 192 C66 174 158 177 212 184 Q263 189 315 209 Q332 212 348 197',jaw)
 result+='<clipPath id="gate"><path d="'+lower+' L350 0 H0 V'+n(jaw(62,192)[1])+'Z"/></clipPath>'
 neck='<g id="baleen" clip-path="url(#gate)" opacity="'+n(alpha)+'">'
 for(let i=31;i>=0;i--){
 const t=(i+.45)/32,env=Math.sin(Math.PI*t)**.63,x=84+206*t
 const [a,b]=head(x,177+.00075*(x-144)**2+.0000032*Math.max(0,x-167)**3)
 const len=(8+env*67)*1.443*(1+.015*Math.sin(i*31)),bend=.18+.19*t+.48*(1-extent)
 const sway=.78*env*alpha*(3.25*Math.sin(35*clock-t*4.4)+1.55*Math.sin(5*clock+1.6*i)+.85*Math.sin(7*clock-i*.7))
 const fold=smooth((55-angle)/52)*(.87+.13*env)
 function P(f,v=0,dx=0,dy=0){
 const u=Math.max(0,(f-.2)/.8),r=fold*u*u
 return n(a+sway*u**3+len*(bend*f*(.32+.68*f)+r*.26)+v*7.2*(1-.79*f)+dx)+','+n(b-1+(len+1)*f-len*r*.53-sway*u*u*.36+dy)
 }
 anchors[i]=f=>P(f,.76).split(',').map(Number)
 const edge=v=>P(0,v)+' Q'+P(.25,v)+' '+P(.5,v)+' Q'+P(.75,v)+' '+P(1,v)
 neck+='<path fill="#142d58" d="M'+edge(0)+' L'+P(1,1)+' Q'+P(.75,1)+' '+P(.5,1)+' Q'+P(.25,1)+' '+P(0,1)+'Z"/><path d="M'+edge(.31)+'" stroke="#4074ad" stroke-width="1.7"/><path d="M'+edge(.12)+'" stroke="#84d8ff" stroke-width=".92"/>'
 let hair=''
 for(let j=0;j<12;j++){const f=.34+.06*j,h=(5+3*Math.sin(i*37+j*4))*f;hair+='M'+P(f,.7)+'q'+n(h*.45)+',1 '+n(h*.65)+','+n(h)}
 neck+='<path d="'+hair+'" stroke="#8fdafa" stroke-opacity=".62" stroke-width=".48"/>'
 }
 neck+='</g><path d="'+upper+'" stroke="#80d7ff" stroke-width="1.4"/>'
 }
 }
 if(filter&&water){let [inside,out,catchLayer]=currents(act,angle,typeof jaw==='function'?jaw:null,anchors);neck+=inside;jets=out;krill=catchLayer}
 groups.eye=expression(groups.eye,time)
 if(water&&filter&&act>18.35&&act<21.65){for(const id of ['pouch','mantle'])groups[id]=gulp(groups[id],act);result=result.replace(/<clipPath id="bagClip".*?<\/clipPath>/,s=>gulp(s,act))}
 result=result.replace('translate(653 88) rotate(-55) scale(74 20)',m.offset)+'</defs>'
 for(const id in groups){
 if(id==='eye')result+=overlay+jets+krill
 if(id==='pouch')result+=extra+neck
 const opts=id==='near-fin'?' transform="rotate('+m.near+' 355 210)"':id==='far-fin'?' transform="rotate('+m.far+' 238 285)"'+(opacity<1?' opacity="'+round(opacity)+'"':''):''
 result+='<g id="'+id+'"'+opts+'>'+groups[id]+'</g>'
 }
 return result+'</svg>'
}
function feeding(t){
const a=75*smooth((t-3)/6)-20*smooth((t-9)/3)-50*smooth((t-12)/7)-5*smooth((t-19)/3)
const p=smooth((t-5)/8)*(1-smooth((t-14)/8))
return [Math.max(0,a),p]
}
const fit=markup=>markup.replace('20 8 720 360','-18 -1 782 503.96').replace('height="720"','height="928"').replace('V02','V09')
function baseFrame(t,filter=true,water=true,body=t){
 const [a,p]=feeding(t)
 return fit(scene(body,a,p,6,filter,water,t))
}
/* спокойное плавание с закрытой пастью */
function calm(body){return fit(scene(body,0,0,6,true,false))}
/* моргание по клику: секунд с клика, -1 — нет */
let poke=-1
const blinkNow=k=>{poke=k}
function expression(markup,t){
 const ramp=(a,b)=>smooth((t-a)/(b-a)),blink=(a,b,c,d)=>ramp(a,a+b)-ramp(a+b+c,a+b+c+d)
 const rk=t=>smooth((poke-t)/.32),z=Math.min(1,blink(1.7,.26,.09,.46)+blink(20.65,.32,.11,.52)+(poke>=0?rk(0)-smooth((poke-.43)/.52):0))
 const lock=ramp(.45,1.66)*(1-ramp(12.1,14.4))
 const x=round(.39*lock*(-5.3+.38*Math.sin(t*1.6)+2.5*ramp(6.6,9.3)+.95*ramp(9.6,12.1)))
 const y=round(.39*lock*(1.55+.28*Math.sin(t*1.3)+1.85*ramp(6.6,9.3)-.8*ramp(9.6,12.1)))
 const gain=round(ramp(2.15,3.25)*(1-ramp(3.35,6.1))*(1-z))
 if(!x&&!y&&!gain&&!z)return markup
 const a=markup.indexOf('<ellipse'),b=markup.indexOf('<path',a)
 const iris=markup.slice(a,b)
 return markup.slice(0,a)+'<g transform="translate('+x+' '+y+')" opacity="'+round(1-z)+'">'+iris+'<g opacity="'+gain+'"><ellipse cx="300" cy="172" rx="18" ry="12" opacity=".32" fill="url(#warm)"/><circle cx="299.6" cy="172.2" r="3.7" stroke="#ffba49" stroke-width=".92"/></g></g>'+markup.slice(b)+'<g opacity="'+round(z)+'"><path d="M280 174 Q296 161 319 168 Q302 187 280 174" fill="#102342"/><path d="M281 174 Q299 180 317 168" stroke="#020d22" stroke-width="2.1"/><path d="M284 175 Q299 181 314 171" stroke="#5081a1" stroke-width=".6"/></g>'
}
function gulp(html,time){
 const strength=smooth((time-18.35)/.48)*smooth((21.65-time)/.8)
 if(!strength)return html
 const move=(x,y)=>{
 const offset=(x-259-59*(time-18.35))/38.3
 const swell=Math.exp(-offset*offset),contract=Math.exp(-((offset+1.23)**2))
 const w=strength*smooth((y-217)/88)*smooth((x-155)/57)*smooth((507-x)/89)
 return [x+w*1.56*swell,y+w*(6.64*swell-5.08*contract)]
 }
 return html.replace(/ d="([^"]+)"/g,(_,d)=>' d="'+prepare(d,true)({move})+'"')
}

const shieldLines=[[23.0, 34.5, 19.0, 52.0, 36.0, 65.0], [28.0, 33.0, 24.0, 52.0, 40.0, 67.0], [33.0, 31.5, 29.0, 52.0, 44.0, 69.0], [38.0, 30.0, 34.0, 52.0, 48.0, 71.0], [43.0, 28.5, 39.0, 52.0, 52.0, 73.0], [48.0, 27.0, 44.0, 52.0, 56.0, 75.0], [53.0, 28.5, 49.0, 52.0, 60.0, 73.0], [58.0, 30.0, 54.0, 52.0, 64.0, 71.0], [63.0, 31.5, 59.0, 52.0, 68.0, 69.0], [68.0, 33.0, 64.0, 52.0, 72.0, 67.0], [73.0, 34.5, 69.0, 52.0, 76.0, 65.0]];
const word='M135 0V-1490H726Q890 -1490 999.5 -1440.5Q1109 -1391 1163.5 -1305.0Q1218 -1219 1218 -1107Q1218 -1019 1183.0 -953.5Q1148 -888 1087.5 -846.5Q1027 -805 950 -787V-772Q1034 -769 1108.5 -724.5Q1183 -680 1229.5 -600.5Q1276 -521 1276 -411Q1276 -293 1218.0 -200.0Q1160 -107 1046.5 -53.5Q933 0 764 0ZM440 -251H704Q838 -251 900.0 -303.0Q962 -355 962 -440Q962 -503 931.5 -551.5Q901 -600 845.0 -627.5Q789 -655 712 -655H440ZM440 -864H681Q746 -864 798.0 -887.5Q850 -911 879.5 -954.5Q909 -998 909 -1058Q909 -1139 851.5 -1190.0Q794 -1241 687 -1241H440ZM1747 22Q1641 22 1556.5 -15.5Q1472 -53 1423.5 -127.5Q1375 -202 1375 -313Q1375 -406 1409.5 -469.0Q1444 -532 1503.5 -570.0Q1563 -608 1638.5 -628.0Q1714 -648 1797 -656Q1894 -666 1953.5 -674.5Q2013 -683 2040.5 -701.5Q2068 -720 2068 -756V-761Q2068 -809 2048.0 -842.0Q2028 -875 1988.5 -892.5Q1949 -910 1893 -910Q1835 -910 1792.0 -892.5Q1749 -875 1722.0 -846.0Q1695 -817 1682 -781L1407 -826Q1436 -924 1503.0 -992.0Q1570 -1060 1669.5 -1096.0Q1769 -1132 1894 -1132Q1984 -1132 2069.0 -1110.5Q2154 -1089 2221.5 -1044.0Q2289 -999 2328.5 -926.5Q2368 -854 2368 -753V0H2084V-155H2074Q2047 -103 2002.0 -63.5Q1957 -24 1893.5 -1.0Q1830 22 1747 22ZM1832 -189Q1903 -189 1956.5 -217.0Q2010 -245 2040.0 -293.0Q2070 -341 2070 -400V-521Q2057 -511 2030.0 -503.0Q2003 -495 1970.0 -489.0Q1937 -483 1905.0 -478.0Q1873 -473 1848 -470Q1793 -462 1751.0 -444.0Q1709 -426 1686.0 -396.5Q1663 -367 1663 -321Q1663 -278 1685.0 -248.5Q1707 -219 1745.0 -204.0Q1783 -189 1832 -189ZM2876 -1490V0H2576V-1490ZM3588 22Q3417 22 3293.0 -48.0Q3169 -118 3102.5 -247.0Q3036 -376 3036 -553Q3036 -726 3102.0 -856.0Q3168 -986 3289.0 -1059.0Q3410 -1132 3573 -1132Q3683 -1132 3778.0 -1097.0Q3873 -1062 3945.0 -991.5Q4017 -921 4057.5 -815.0Q4098 -709 4098 -565V-481H3159V-669H3951L3811 -619Q3811 -706 3784.5 -770.5Q3758 -835 3705.5 -870.5Q3653 -906 3576 -906Q3498 -906 3443.5 -870.0Q3389 -834 3361.0 -772.5Q3333 -711 3333 -632V-499Q3333 -402 3365.5 -336.0Q3398 -270 3456.5 -237.0Q3515 -204 3593 -204Q3646 -204 3689.0 -219.0Q3732 -234 3762.5 -263.5Q3793 -293 3809 -336L4081 -285Q4054 -193 3987.0 -123.5Q3920 -54 3819.5 -16.0Q3719 22 3588 22ZM4760 22Q4589 22 4465.0 -48.0Q4341 -118 4274.5 -247.0Q4208 -376 4208 -553Q4208 -726 4274.0 -856.0Q4340 -986 4461.0 -1059.0Q4582 -1132 4745 -1132Q4855 -1132 4950.0 -1097.0Q5045 -1062 5117.0 -991.5Q5189 -921 5229.5 -815.0Q5270 -709 5270 -565V-481H4331V-669H5123L4983 -619Q4983 -706 4956.5 -770.5Q4930 -835 4877.5 -870.5Q4825 -906 4748 -906Q4670 -906 4615.5 -870.0Q4561 -834 4533.0 -772.5Q4505 -711 4505 -632V-499Q4505 -402 4537.5 -336.0Q4570 -270 4628.5 -237.0Q4687 -204 4765 -204Q4818 -204 4861.0 -219.0Q4904 -234 4934.5 -263.5Q4965 -293 4981 -336L5253 -285Q5226 -193 5159.0 -123.5Q5092 -54 4991.5 -16.0Q4891 22 4760 22ZM5727 -647V0H5427V-1118H5710L5715 -839H5697Q5741 -979 5830.5 -1055.5Q5920 -1132 6062 -1132Q6178 -1132 6264.5 -1081.5Q6351 -1031 6398.5 -936.5Q6446 -842 6446 -711V0H6146V-659Q6146 -763 6092.5 -822.0Q6039 -881 5944 -881Q5881 -881 5831.5 -853.5Q5782 -826 5754.5 -774.0Q5727 -722 5727 -647ZM6868 19Q6795 19 6745.0 -30.5Q6695 -80 6695 -153Q6695 -226 6745.0 -275.5Q6795 -325 6868 -325Q6941 -325 6991.0 -275.5Q7041 -226 7041 -153Q7041 -80 6991.0 -30.5Q6941 19 6868 19ZM7912 -1118V-889H7182V-1118ZM7379 0V-1204Q7379 -1323 7426.5 -1402.0Q7474 -1481 7556.0 -1520.5Q7638 -1560 7742 -1560Q7813 -1560 7871.5 -1548.5Q7930 -1537 7957 -1529L7903 -1303Q7884 -1308 7858.5 -1313.0Q7833 -1318 7803 -1318Q7735 -1318 7706.5 -1285.5Q7678 -1253 7678 -1194V0ZM8057 0V-1118H8357V0ZM8207 -1264Q8139 -1264 8091.0 -1309.0Q8043 -1354 8043 -1418Q8043 -1482 8091.0 -1527.0Q8139 -1572 8207 -1572Q8275 -1572 8323.5 -1527.5Q8372 -1483 8372 -1418Q8372 -1354 8323.5 -1309.0Q8275 -1264 8207 -1264ZM9119 -1118V-889H8456V-1118ZM8610 -1384H8910V-327Q8910 -274 8933.5 -248.5Q8957 -223 9012 -223Q9029 -223 9060.0 -227.5Q9091 -232 9107 -236L9150 -11Q9100 4 9050.5 10.0Q9001 16 8956 16Q8788 16 8699.0 -66.0Q8610 -148 8610 -301Z'
function frame(t,plates=true,water=true,zoom=1,pose=t,own=false){
 const s=t>=23.75?emptyScene:baseFrame(t,plates,water,pose)
 if(t<=19.25)return s
 const n=round,mix=(a,b,u)=>a+(b-a)*u,p=Math.max(0,Math.min(1,(t-25.25)/2.5)),blend=smooth(p),merge=smooth((p-.12)/.74),smile=smooth((t-23.35)/1.65),ink=smooth((p-.31)/.69),thick=smooth((p-.42)/.55)
 const idx=s.indexOf('</defs>')+7
 let out=s.slice(0,idx),body=s.slice(idx,s.indexOf('</svg>'))
 if(t<23.75){
 /* own: тело не смывается волной, уход рисует whale.js по группе fx */
 if(own)out+='<g class="fx">'+body+'</g>'
 else if(t<=20.75)out+=body
 else{
 const q=(t-20.75)/3,x=765-1360*q
 out+='<defs><linearGradient id="wash" gradientUnits="userSpaceOnUse" x1="'+n(x)+'" y1="230" x2="'+n(x+498)+'" y2="408"><stop stop-color="white"/><stop offset=".5" stop-color="white" stop-opacity=".5"/><stop offset="1" stop-color="white" stop-opacity="0"/></linearGradient><mask id="veil" maskUnits="userSpaceOnUse" x="-18" y="-1" width="782" height="504"><rect x="-18" y="-1" width="782" height="504" fill="url(#wash)"/></mask></defs><g mask="url(#veil)" opacity="'+n(1-smooth((q-.8)/.2))+'">'+body+'</g>'
 }
 }
 const scale=.605*(1+(zoom-1)*blend)
 let lines=''
 for(let i=0;i<32;i++){
 const u=(i+.45)/32,g=Math.floor((i+.5)*11/32),lead=Math.floor((g+.5)*32/11)
 const opacity=smooth((t-19.25-.64*(1-u))/.86)*(i===lead?1:1-smooth((p-.47)/.36))
 if(!opacity)continue
 const [a,b,c,d,e,f]=shieldLines[g],X=v=>373+(v-49.05)*4.8*scale,Y=v=>251+(-49+(v-51.1)*4.8)*scale
 const env=Math.sin(Math.PI*u)**.63,len=(8+env*67)*1.443*(1-.0175*Math.sin(i*37.31+Math.sin(i*4.97)*2))
 const x=84+206*u,y=177+.00075*(x-144)**2+.0000032*Math.max(0,x-167)**3-(309-x)*Math.tan(R(feeding(t)[0]*.12))+smile*.78*(13-34*(u-.5)-98*(u-.5)**2)
 let path=''
 if(p===1)path='M'+n(X(a))+','+n(Y(b))+'Q'+n(X(c))+','+n(Y(d))+' '+n(X(e))+','+n(Y(f))
 else for(let j=0;j<=20;j++){
 const z=j/20,h=1-z,k=.72*z,r=(.87+.13*env)*Math.max(0,(k-.2)/.8)**2
 const dx=x+len*((.66+.19*u)*k*(.32+.68*k)+r*.26)*.31,dy=y+len*(.43*k+.1*k*k)
 path+=(j?'L':'M')+n(mix(dx,X(h*h*a+2*h*z*c+z*z*e),merge)+(blend-merge)*182)+','+n(mix(dy,Y(h*h*b+2*h*z*d+z*z*f),merge)+(blend-merge)*23-14*Math.sin(Math.PI*blend))
 }
 lines+='<path d="'+path+'" opacity="'+n(opacity)+'"/>'
 }
 const tint=(a,b)=>Math.round(mix(a,b,ink))
 for(const [color,w,alpha] of [['#f48b15',7,.31*(1-ink)],['rgb('+tint(220,20)+','+tint(114,84)+','+tint(5,102)+')',mix(2.75,9.6*scale,thick),.93+.07*ink],['#ffbf43',1.28,.98*(1-ink)]])
 if(alpha>0)out+='<g stroke="'+color+'" stroke-width="'+n(w)+'" stroke-linecap="'+(ink>.97?'butt':'round')+'" opacity="'+n(alpha)+'">'+lines+'</g>'
 const textIn=smooth((t-27.75)/.95)
 if(textIn)out+='<path fill="#145466" opacity="'+n(textIn)+'" transform="translate(373 '+n(251+scale*(163+10*(1-textIn)))+') scale('+scale*.03479973736047275+') translate(-4569 0)" d="'+word+'"/>'
 return out+'</svg>'
}


const emptyScene=baseFrame(0).split("</defs>")[0]+"</defs></svg>"


export { baseFrame, calm, frame as smile, blinkNow };
