"""
Builds only some of a recipe's panels, in seconds where the whole car takes ten minutes: to try a new seam, a
view or an option on the panel it concerns and its neighbours, before building everything.

    blender -b --factory-startup -P blender/cast_subset.py -- <recipe.py> <source.blend> <out.blend> <panel,panel,...>

The names are the ones the recipe gives panel() ('body_door' for both doors). The recipe is run down to joined(),
so the panels named are cast, brought together along their seams and saved with the source for
blender/cast_check.py and blender/cast_review.py; what a recipe lays on the finished car after that (strips,
mouldings, wheels) is left out, and so is its --game file. Each panel's rim is printed as it is meshed: when
panel() stops with "an outline crosses itself", the points show where. What a recipe builds before joined() without
panel() (the Volpe's plain rear bumper) is in every subset.

The check's lines for seams against panels that were not built are of course missing: a subset passing says
nothing about the whole car.
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cast  # noqa: E402

recipe, source, out, wanted = sys.argv[sys.argv.index('--') + 1:]
wanted = wanted.split(',')
meshed = cast.meshed


def printing(name, rims, *rest):
    for rim in rims:
        print(f'{name}: a rim of {len(rim)} points:', ' '.join(f'({p[0] * 1000:.1f},{p[1] * 1000:.1f})' for p in rim))
    return meshed(name, rims, *rest)


cast.meshed = printing
text = open(recipe).read()
start = 'bpy.ops.wm.read_factory_settings(use_empty=True)\n'
only = (f"_panel = panel\n\n\ndef panel(source, seams, name, *rest, **more):\n"
        f"    return _panel(source, seams, name, *rest, **more) if name in {wanted!r} else []\n")
text = text[:text.index('joined(made)\n')].replace(start, start + only) + 'joined(made)\nreference(source)\nbpy.ops.wm.save_as_mainfile(filepath=args[1])\n'
sys.argv = sys.argv[:sys.argv.index('--') + 1] + [source, out]
exec(compile(text, recipe, 'exec'), {'__name__': '__main__', '__file__': os.path.abspath(recipe)})
