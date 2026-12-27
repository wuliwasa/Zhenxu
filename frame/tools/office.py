
"""Read visible document paragraphs or the first visible spreadsheet, without extracting archive members."""
import sys, io, re, zipfile, csv, posixpath, pathlib
from xml.etree import ElementTree as ET
def read(z,name):
    data=z.getinfo(name)
    if data.flag_bits&1 or data.file_size>24*1024*1024:
        raise ValueError("文档有加密或单页过大，请另存为精简文档")
    body=z.read(name)
    if b'<!' in body or b'\0' in body:raise ValueError("文档包含不支持的 XML 声明")
    node=ET.fromstring(body)
    for el in node.iter():el.tag=el.tag.split("}")[-1]
    return node
def output(rows):
    text=io.StringIO()
    w=csv.writer(text,delimiter="\t",lineterminator="\n")
    for row in rows:
        if len(row)==1:
            text.write(row[0]+"\n")
        else:
            w.writerow(row)
        if text.tell()>100000:raise ValueError("剧本超过十万字，请分集导入")
    print(text.getvalue(),end="")
def docs(z):
    document=read(z,"word/document.xml")
    def words(el):
        return ''.join(node.text or '' if node.tag=='t' else ' ' if node.tag in ('br','tab') else '' for node in el.iter()).strip()
    for node in document.find("body"):
        if node.tag=="p":
            yield [words(node)]
        if node.tag=="tbl":
            for row in node.findall("tr"):
                yield ['\n'.join(words(p) for p in cell.findall('p')) for cell in row.findall("tc")]
def sheetname(z):
    entries=read(z,"xl/workbook.xml").findall("sheets/sheet")
    entry=next((el for el in entries if el.get("state","visible")=="visible"),None)
    if entry is None: raise ValueError("没有可见的工作表")
    key=next(v for k,v in entry.attrib.items() if k.endswith("}id"))
    links=read(z,"xl/_rels/workbook.xml.rels")
    target=next(x.get('Target') for x in links if x.get("Id")==key and not x.get("TargetMode"))
    path=posixpath.normpath(posixpath.join("xl",target)).lstrip("/")
    if not path.startswith("xl/worksheets/") or not path.endswith(".xml"):raise ValueError("工作表格式不支持")
    return path
def sheets(z):
    strings=[]
    if 'xl/sharedStrings.xml' in z.namelist():
        strings=[''.join(x.text or '' for x in cell.iter("t")) for cell in read(z,"xl/sharedStrings.xml").findall("si")]
    times=set()
    if 'xl/styles.xml' in z.namelist():
        styles=read(z,"xl/styles.xml")
        custom={v.get("numFmtId"):v.get("formatCode","") for v in styles.findall('numFmts/numFmt')}
        for i,xf in enumerate(styles.findall('cellXfs/xf')):
            k=xf.get("numFmtId","0")
            if int(k) in (18,19,20,21,45,46,47) or re.search(r'[hm]\]?:[ms]',custom.get(k,''),re.I):
                times.add(str(i))
    for r in read(z,sheetname(z)).findall("sheetData/row"):
        if r.get("hidden")=="1":continue
        row=[]
        for c in r.findall("c"):
            index=0
            for ch in re.match(r"^[A-Z]*",c.get("r","")).group(0):
                index=index*26+(ord(ch)-64)
            if index>128:continue
            while len(row)<index-1:row.append('')
            t=c.get("t","n")
            v=c.findtext("v") or ""
            if t=="inlineStr":v=''.join(x.text or '' for x in c.iter("t"))
            elif t=="s" and v:v=strings[int(v)]
            elif t=="n" and c.get("s") in times and v:v=str(round(float(v)*86400,6))
            row.append(v)
        if row and any(row):yield row
def main():
    file=pathlib.Path(sys.argv[1])
    if file.stat().st_size>96*1024**2:raise ValueError("文档较大，请转存为文本或 CSV")
    with zipfile.ZipFile(file) as z:
        if len(z.infolist())>20000:raise ValueError("文档包含过多组件")
        if file.suffix.lower()==".xlsx":output(sheets(z))
        elif file.suffix.lower()==".docx":output(docs(z))
        else:raise ValueError("不支持的文档")
if __name__=='__main__':
    try: main()
    except ValueError as e: sys.exit(str(e))
    except Exception: sys.exit("文档无法读取，请检查是否加密，或另存为 CSV、TXT 再导入")
