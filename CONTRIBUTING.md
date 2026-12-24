# Contributing to QuantStudio

Bug reports, validation data and code are welcome. Two rules are not negotiable, because the project depends on them: **contributions need a signed CLA**, and **measurements must stay equivalent to ImageJ**.

## Contributor License Agreement (required)

QuantStudio is offered under the AGPL-3.0 and under a commercial license. Offering both is only possible if the copyright holder has sufficient rights in every line, so no external contribution can be merged without a CLA.

**To sign**, add this line to every commit message (`git commit -s` adds the second one):

```
CLA: I agree to the QuantStudio CLA v1.0
Signed-off-by: Your Name <you@example.org>
```

### CLA v1.0

By signing, you agree that for every contribution you submit to this project:

1. **You keep your copyright.** This agreement is a license, not an assignment.
2. **Copyright license.** You grant Erdem Bayraktar a perpetual, worldwide, non-exclusive, royalty-free, irrevocable license to reproduce, modify, publicly display, sublicense and distribute your contribution and derivative works, **under any license terms, including the AGPL-3.0 and proprietary commercial licenses**.
3. **Patent license.** You grant Erdem Bayraktar and all recipients of the software a perpetual, worldwide, royalty-free license to any patent claims you can license that your contribution necessarily infringes.
4. **You have the right to contribute.** The work is yours, or you have permission from its owner. If your employer has rights in what you write, you have its permission.
5. **Third-party material is disclosed.** You name the source and license of anything you did not write.
6. **No warranty.** You provide the contribution as is.

If you contribute on behalf of an organisation, write to hello@example.com for the corporate version.

## Never copy GPL code

Third-party GPL or AGPL code would end our ability to dual-license.

- Do **not** port, translate or paraphrase source from Fiji plugins (Auto Threshold, Coloc 2, Bio-Formats and others). They are GPL. Work from the published paper, and compare **outputs**.
- ImageJ 1.x itself (`ij.jar`) is in the public domain and may be used as a reference.
- New dependencies must be MIT, BSD, ISC or Apache-2.0. `npm run audit:licenses` fails otherwise.

## Numerical changes

If you touch `services/engine/engine/core` or `modules`:

- keep the pipeline in `float64`; never cast to `uint8` before measuring;
- add a test with an **analytically known** answer;
- if ImageJ has the same operation, extend the macros in `tests/validation` and regenerate the reference with `make fiji-reference` (needs a local Fiji);
- report the deviation you measured, not the one you expected.

## Before you open a pull request

```bash
make test
```

This runs the engine tests, the Fiji cross-check, type checks, linters and the license audit.
