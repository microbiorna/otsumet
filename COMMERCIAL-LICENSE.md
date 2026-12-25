# Otsumet Commercial License

Copyright © 2026 Erdem Bayraktar. All rights reserved.

Otsumet is dual-licensed. You may use it under **either**:

1. the **GNU Affero General Public License v3.0** ([LICENSE](LICENSE)), at no cost; or
2. this **Commercial License**, granted by the copyright holder for a fee.

You need the Commercial License if you cannot, or do not want to, meet the AGPL's obligations. If the AGPL works for you, you do not need this document.

## When you need a commercial license

| Situation | AGPL-3.0 | Commercial |
|---|---|---|
| Analyze your own data, publish the results | Yes | Yes |
| Modify the code for internal use on your own machines | Yes | Yes |
| Distribute a modified version **with** its complete source under the AGPL | Yes | Yes |
| Ship it inside a closed-source product (OEM) | No | Yes |
| Offer it, or a modified version, over a network without publishing the source | No | Yes |
| Link the engine into proprietary software | No | Yes |
| Your organization's policy prohibits AGPL software | No | Yes |
| Warranty, indemnity, support terms or a purchase order | No | Yes |

Results you produce (measurements, figures, reports, protocols) belong to you under both licenses.

## 1. Definitions

- **"Licensor"** means Erdem Bayraktar.
- **"Licensee"** means the person or legal entity named in the Order.
- **"Software"** means Otsumet in source and binary form, including the desktop application, the analysis engine, and their documentation, in the versions covered by the Order.
- **"Order"** means a quote, invoice, checkout record or signed agreement that names the edition, the number of seats or sites, the term, and the fee.
- **"Seat"** means one named individual who may use the Software on the devices they control.

## 2. Grant

Subject to payment of the fee in the Order, the Licensor grants the Licensee a non-exclusive, non-transferable, worldwide license, for the term in the Order, to:

- (a) install and use the Software for any internal purpose, including commercial research, contract research and regulated environments;
- (b) modify the Software and create derivative works for internal use, **without** any obligation to disclose the source of those modifications;
- (c) deploy the Software on premises, in a private cloud, or on air-gapped systems; and
- (d) **only where the Order says "OEM"**, embed the Software in the product named in the Order and distribute it in object form to end users, under terms at least as protective as these.

The AGPL does not apply to copies used under this Commercial License.

## 3. Editions

| Edition | Scope |
|---|---|
| Academic Pro | One Seat, for non-commercial research and teaching |
| Lab / PI | All members of one research group under a single principal investigator |
| Biotech / Enterprise | Seats or sites as set out in the Order, commercial use, on-premises deployment, priority support |
| OEM | Embedding and redistribution as set out in the Order |

## 4. Restrictions

The Licensee may not:

- (a) resell, sublicense, rent or lend the Software, or offer it to third parties as a hosted service, except as the Order allows;
- (b) remove or alter copyright, license or attribution notices, including those of third-party components;
- (c) share license keys outside the Seats, group or sites covered by the Order; or
- (d) use the Licensor's names or marks to endorse derived products without written permission.

## 5. Third-party components

The Software includes open-source components under permissive licenses (MIT, BSD, ISC, Apache-2.0 and comparable terms). Their names and license texts are in `THIRD-PARTY-LICENSES.txt`, which is installed with the Software. Those components remain under their own licenses, and nothing here limits rights granted by them.

Three components have copyleft licenses that do not extend to the Software: `option-ext` (MPL-2.0, which covers only its own files; they are used unchanged), the PyInstaller bootloader (GPL-2.0-or-later with an exception for the programs it starts) and, on Windows, the GCC runtime inside the numerical libraries (GPL-3.0-or-later with the GCC Runtime Library Exception). The project includes no other GPL or AGPL third-party code; `npm run audit:licenses` checks the declared licenses.

## 6. Research use only

The Software is intended for research. It is **not** a medical device, and it has not been cleared or approved for diagnosis or for clinical decision-making. The Licensee is responsible for validating it for its own use, including any use under GLP, GMP or 21 CFR Part 11.

## 7. Updates and support

The Order sets the update and support period. Without a stated period, the Licensee receives updates released within twelve months of purchase, and may keep using the last version received after that.

## 8. Warranty and liability

The Licensor warrants that it has the right to grant this license. **Except for that warranty, and to the extent the law allows, the Software is provided "as is", without warranties of merchantability, fitness for a particular purpose or non-infringement.**

To the extent the law allows, neither party is liable for indirect or consequential loss, and the Licensor's total liability is limited to the fees paid in the twelve months before the claim. Nothing here excludes liability that cannot be excluded by law.

## 9. Term and termination

The license ends when its term expires, or 30 days after written notice of a material breach that has not been cured. On termination the Licensee must stop using the Software under this license; rights under the AGPL are unaffected.

## 10. General

An Order signed by both parties prevails over this document. If a provision is unenforceable, the rest stays in effect. The Order names the governing law and venue.

---

**This document describes the terms on offer. A commercial license takes effect only through an Order.**
To request a quote or an invoice, write to licensing@otsumet.com or visit https://otsumet.com/pricing.
