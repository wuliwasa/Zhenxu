import opentimelineio as ot
from pathlib import Path
t=ot.adapters.read_from_file(str(Path('../bench/otio-test.otio').resolve()))
print(t.name,t.duration(),len(t.tracks),[(m.name,m.marked_range.start_time.value) for m in t.tracks.markers])
for tr in t.tracks: print(tr.kind,tr.name,[(c.name,round(c.range_in_parent().start_time.rescaled_to(30).value),round(c.duration().rescaled_to(30).value),[e.effect_name for e in c.effects]) for c in tr.find_clips()])
assert t.duration().rescaled_to(30).value==160
assert len(t.tracks.markers)==1
ot.adapters.write_to_file(t,'../bench/otio-checked.otio')
