"""Read-only orientation diagnostics for rally-sim ModelData and Blender meshes."""
import argparse
import base64
from collections import defaultdict
import re
import struct
import sys
from pathlib import Path

try:
    import bpy
    from mathutils.bvhtree import BVHTree
except ImportError:
    bpy = None


def sub(a, b):
    return tuple(x-y for x, y in zip(a, b))


def dot(a, b):
    return sum(x*y for x, y in zip(a, b))


def normal(a, b, c):
    x, y, z = sub(b, a)
    u, v, w = sub(c, a)
    return y*w-z*v, z*u-x*w, x*v-y*u


def exported(path, name):
    records = re.findall(r"\{\s*name\s*:[^{}]*\}", path.read_text(encoding="utf-8"))
    matches = [r for r in records if re.search(r"\bname\s*:\s*'" + re.escape(name) + "'", r)]
    if len(matches) != 1:
        raise ValueError(f"{path}: förväntade en del med namnet {name}")
    record = matches[0]

    def read(key, fmt):
        match = re.search(r"\b" + key + r"\s*:\s*'([^']+)'", record)
        if not match:
            raise ValueError(f"Saknar {key} i {name}")
        return list(struct.iter_unpack(fmt, base64.b64decode(match[1], validate=True)))

    pos, faces = read("pos", "<hhh"), read("index", "<HHH")
    if max(map(max, faces)) >= len(pos):
        raise ValueError("Index utanför pos")
    if re.search(r"\bnor\s*:", record):
        normals = read("nor", "<bbb")
        if len(normals) != len(pos):
            raise ValueError("Olika längd på nor och pos")
        against = []
        for i, face in enumerate(faces):
            n = normal(*(pos[j] for j in face))
            if any(dot(n, normals[j]) < 0 for j in face):
                against.append(i)
        print(f"nor mot geometrisk normal i minst ett hörn: {len(against)}, exempel {against[:6]}")
    else:
        print("Inga lagrade nor. Kontrollerar geometrisk riktning.")
    # Blender splits vertices by material and shading. Rejoin exact mm positions per part only.
    unique = {}
    indices = [unique.setdefault(p, len(unique)) for p in pos]
    return list(unique), [tuple(indices[j] for j in f) for f in faces]


def inspect_mesh(points, faces, scale, label):
    """Report each edge-connected shell separately. scale converts coordinates to metres."""
    print(f"{label} · {len(faces)} trianglar")
    if not faces:
        raise ValueError("Tomt nät")
    edges = defaultdict(list)
    neighbours = [set() for _ in faces]
    flat, duplicate, seen = set(), set(), set()
    for i, face in enumerate(faces):
        if not any(normal(*(points[v] for v in face))):
            flat.add(i)
        key = tuple(sorted(face))
        if key in seen:
            duplicate.add(i)
        seen.add(key)
        for a, b in zip(face, face[1:] + face[:1]):
            entries = edges[min(a, b), max(a, b)]
            if entries:
                j = entries[0][0]
                neighbours[i].add(j)
                neighbours[j].add(i)
            entries.append((i, a < b))
    problems = defaultdict(list)
    for edge, uses in edges.items():
        kind = ("öppen" if len(uses) == 1 else "flerdelad" if len(uses) > 2
                else "samma riktning" if uses[0][1] == uses[1][1] else None)
        if kind:
            problems[uses[0][0]].append((kind, edge, [i for i, _ in uses]))
    if bpy is None:
        print("Självkorsningar ej kontrollerade. Kör i Blender för BVH-kontroll.")
    left = set(range(len(faces)))
    while left:
        todo, group = [left.pop()], []
        while todo:
            i = todo.pop()
            group.append(i)
            new = neighbours[i] & left
            left.difference_update(new)
            todo.extend(new)
        issues = [p for i in group for p in problems[i]]
        counts = [sum(k == kind for k, _, _ in issues)
                  for kind in ("öppen", "flerdelad", "samma riktning")]
        deg, dup = len(flat.intersection(group)), len(duplicate.intersection(group))
        print(f"  Komponent från triangel {min(group)} · {len(group)} st · öppna={counts[0]} "
              f">2 ytor={counts[1]} lika riktade={counts[2]} utan yta={deg} dubbletter={dup}")
        if issues:
            print("    Exempel (typ, kant, trianglar):", issues[:3])
        shell = [faces[i] for i in group]
        hits = []
        if bpy is not None and not deg:
            tree = BVHTree.FromPolygons(points, shell, all_triangles=True)
            hits = [(group[i], group[j]) for i, j in tree.overlap(tree)
                    if i < j and set(shell[i]).isdisjoint(shell[j])]
            print(f"    Korsningar utan delade hörn inom komponenten={len(hits)} {hits[:3]}")
        if issues or deg or dup or hits:
            print("    Riktning ej avgjord med volym.")
            continue
        origin = points[shell[0][0]]
        six_v = sum(dot(sub(points[f[0]], origin), normal(*(points[j] for j in f))) for f in shell)
        sign = "positiv" if six_v > 0 else "negativ" if six_v < 0 else "noll"
        print(f"    Signerad volym {six_v * scale**3 / 6:.8g} m³ ({sign})")


def blender_part(name, reference, limit):
    obj = bpy.data.objects.get(name)
    if not obj or obj.type != 'MESH':
        raise ValueError(f"Saknar mesh {name} i Blender")
    mesh = obj.data
    mesh.calc_loop_triangles()
    points = [tuple(obj.matrix_world @ v.co) for v in mesh.vertices]
    faces = [tuple(t.vertices) for t in mesh.loop_triangles]
    inspect_mesh(points, faces, 1, f"Blender · {name}")
    if not reference:
        return
    collection = bpy.data.collections.get('Reference')
    if not collection:
        raise ValueError("Saknar Reference. Öppna den fullständiga cast-filen.")
    source = max((o for o in collection.objects if o.type == 'MESH'),
                 key=lambda o: len(o.data.vertices))
    ref = source.data
    ref.calc_loop_triangles()
    tree = BVHTree.FromPolygons([tuple(source.matrix_world @ v.co) for v in ref.vertices],
                                [tuple(t.vertices) for t in ref.loop_triangles], all_triangles=True)
    lip, bridged = mesh.attributes.get('lip'), mesh.attributes.get('bridged')
    if lip is None or bridged is None:
        raise ValueError("Saknar lip/bridged för jämförelse med cast_check")
    checked = 0
    bad = []
    for i, tri in enumerate(mesh.loop_triangles):
        if lip.data[tri.polygon_index].value or any(bridged.data[j].value for j in tri.vertices):
            continue
        checked += 1
        verts = [points[j] for j in tri.vertices]
        n = normal(*verts)
        centre = tuple(sum(axis)/3 for axis in zip(*verts))
        hit, ref_n, idx, dist = tree.find_nearest(centre)
        if dot(n, ref_n) < 0:
            bad.append((i, centre, n, ref.loop_triangles[idx].polygon_index, hit, ref_n, dist))
    print(f"Motstående referensnormaler={len(bad)}/{checked} · {source.name} · "
          f"nedåtriktade={sum(b[2][2] < 0 for b in bad)} · vänster (x>0)={sum(b[1][0]>0 for b in bad)}")
    def car(p, factor=1000):
        return tuple(round(x*factor, 3) for x in (p[0], p[2], -p[1]))
    for i, centre, n, polygon, hit, ref_n, dist in sorted(bad, key=lambda row: -row[-1])[:limit]:
        print(f"  triangel {i} {car(centre)} mm → referenspolygon {polygon} {car(hit)} mm "
              f"avstånd={dist*1000:.2f} mm referensnormal={car(ref_n, 1)}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--part", required=True, help="Exakt delnamn")
    parser.add_argument("--export", type=Path, help="ModelData-fil (.ts)")
    parser.add_argument("--reference", action="store_true", help="Jämför med Reference i Blender")
    parser.add_argument("--limit", type=int, default=8, help="Antal referensträffar att visa")
    args = parser.parse_args(sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else None)
    if args.limit < 0 or (bpy is None and (args.reference or not args.export)):
        parser.error("Ange --export för Python, kör --reference i Blender och använd --limit ≥ 0")
    if bpy is not None:
        blender_part(args.part, args.reference, args.limit)
    if args.export:
        inspect_mesh(*exported(args.export, args.part), 0.001, f"Export · {args.part}")
