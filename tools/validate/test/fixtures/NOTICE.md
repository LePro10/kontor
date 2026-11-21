# Fixture sources

Real Office-written files used as positive tests (all MIT-licensed upstream, unmodified):

- `default.pptx` - python-pptx default template (https://github.com/scanny/python-pptx, MIT)
- `default.docx` - python-docx default template (https://github.com/python-openxml/python-docx, MIT). It carries a genuine schema
  violation (`w:zoom` without `w:percent`), which the self-test expects to be reported.
- `office-*.pptx|docx|xlsx` - test assets of the Open XML SDK (https://github.com/dotnet/Open-XML-SDK, MIT):
  `v2FxTestFiles/presentation/*`, `v2FxTestFiles/ForTestCase/worksheets.xlsx`,
  `O15Conformance/WD/CommentExTest/*`, `samples/Linq/SvgExample/Content/EmptySlide.pptx`,
  `O15Conformance/XL/WebExtension/Bing.xlsx`.
