"""Read one or two rally-sim ModelData exports. Counts are per object."""
import argparse
import base64
import re
import struct
from pathlib import Path


def field(record, key):
    match = re.search(r"\b" + key + r"\s*:\s*'([^']*)'", record)
    if not match:
        raise ValueError(f"Saknar {key} i ModelData")
    return match[1]


def measure(record):
    def triples(key, fmt):
        raw = base64.b64decode(field(record, key), validate=True)
        if not raw or len(raw) % 6:
            raise ValueError(f"Ogiltig längd för {key}")
        return list(struct.iter_unpack(fmt, raw))

    points = triples("pos", "<hhh")
    faces = triples("index", "<HHH")
    zero = duplicate = 0
    seen = set()
    for triangle in faces:
        a, b, c = (points[i] for i in triangle)
        u = [p - q for p, q in zip(b, a)]
        v = [p - q for p, q in zip(c, a)]
        if all(u[i] * v[i-1] == u[i-1] * v[i] for i in range(3)):
            zero += 1
        else:
            key = tuple(sorted((a, b, c)))
            duplicate += key in seen
            seen.add(key)
    return len(faces), zero, duplicate


def load(path):
    data = path.read_text(encoding="utf-8")
    records = re.findall(r"\{\s*name\s*:[^{}]*\}", data)
    if not records or len(records) != len(re.findall(r"\bpos\s*:", data)):
        raise ValueError(f"{path} har ett okänt format")
    result = {}
    for record in records:
        name = field(record, "name")
        if name in result:
            raise ValueError(f"Upprepat delnamn {name}")
        result[name] = measure(record)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("export", type=Path)
    parser.add_argument("after", type=Path, nargs="?")
    args = parser.parse_args()
    files = [args.export] + ([args.after] if args.after else [])
    try:
        reports = [load(p) for p in files]
    except (ValueError, IndexError, OSError, struct.error) as error:
        parser.error(str(error))
    print("del", *(f"{p.name}/{label}" for p in files
                   for label in ("trianglar", "utan_yta", "dubbletter")), sep="\t")
    for name in sorted(set().union(*reports)):
        print(name, *(v for r in reports for v in r.get(name, ("–",)*3)), sep="\t")
    totals = [tuple(map(sum, zip(*r.values()))) for r in reports]
    print("Totalt", *(v for t in totals for v in t), sep="\t")
    return int(any(totals[-1][1:]))


if __name__ == "__main__":
    raise SystemExit(main())
