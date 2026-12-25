# The stand

A body, a front frame that clicks on, a button that carries the phone's side button to the outside, and a test ring. The cable is a U-shaped one that runs back behind the phone.

**Not yet tested in print.** Print `fit_test` and `color_frame` first.

- `iphone-12/` holds the files for a bare iPhone 12 and the plug sizes of the site's form.
- For another phone, a case, another plug or another fit, use the generator in [`../site`](../site). Its geometry is in `site/src/stand/`: `derive.js` turns a phone into all sizes, `build.js` builds the parts, `check.js` checks them.
- `cd site && npm run check` builds and checks every phone in the list, bare and in a case, and 66 measured phones with invented sizes.

Print in PETG with 0.2 mm layers and no supports: ring 3 walls and 15%, frame and button 4 walls and 100%, body 4 walls and 20%.

Did you print one? Please open an issue with the phone, the printer, and what was too tight or too loose.
