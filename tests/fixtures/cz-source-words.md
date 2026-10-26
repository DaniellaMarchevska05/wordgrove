# Czech image regression fixture

`cz-source-words.jpg` is the user-supplied `Downloads/cz words.jpg`, copied unchanged for reproducible private QA. SHA-256: `53fdd27ec86dcda7aa6ef820c09c227ccbfa9922d7e8ac2654730345efedf749`. The image visibly credits Languages Unlimited, LLC. It is test input only, not a public application illustration or a generated asset.

The test runs the real image validator and attaches its metadata-stripped PNG to a fully stubbed provider call. `cz-assessment.ts` contains expected stub responses, not output observed from a credentialed model. No paid OCR/spelling/grammar verification is claimed.

Reference sense/spelling provenance: ÚJČ SSJČ entries for [čilý/čilost](https://ssjc.ujc.cas.cz/search.php?heslo=%C4%8Dilost&hsubstr=no) and [uvolněný](https://ssjc.ujc.cas.cz/search.php?heslo=uvoln%C4%9Bn%C3%BD&hsubstr=no). These sources inform the regression expectation only; the application does not fetch or depend on a dictionary. Valid feminine `laskavá` and `skvělá` remain surface forms in the test.
