
import zipfile,pathlib
base=pathlib.Path(__file__).resolve().parents[2]/'bench'/'板表验收'
base.mkdir(parents=True,exist_ok=True)
rows=[['镜号','文件名','时长','字幕'],['01','01 访问.mp4','3','啊，天亮了']]
with zipfile.ZipFile(base/'台本.docx','w') as z:
    z.writestr('word/document.xml','<w:document xmlns:w="word"><w:body><w:tbl>'+''.join('<w:tr>'+''.join(f'<w:tc><w:p><w:r><w:t>{v}</w:t></w:r></w:p></w:tc>' for v in row)+'</w:tr>' for row in rows)+'</w:tbl></w:body></w:document>')
with zipfile.ZipFile(base/'台本.xlsx','w') as z:
    z.writestr('xl/workbook.xml','<workbook xmlns:r="relation"><sheets><sheet name="分镜" r:id="rId1"/></sheets></workbook>')
    z.writestr('xl/_rels/workbook.xml.rels','<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>')
    z.writestr('xl/styles.xml','<styleSheet><cellXfs><xf numFmtId="20"/></cellXfs></styleSheet>')
    z.writestr('xl/worksheets/sheet1.xml','<worksheet><sheetData>'+''.join('<row>'+''.join(f'<c t="inlineStr"><is><t>{v}</t></is></c>' if v!="3" else f'<c s="0" t="n"><v>{3/86400}</v></c>' for v in row)+'</row>' for row in rows)+'</sheetData></worksheet>')
