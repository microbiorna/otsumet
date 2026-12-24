"""Prints one JSON Schema covering every public model. Used by scripts/generate-types.mjs."""

import json
import sys

from engine import schemas
from pydantic import BaseModel
from pydantic.json_schema import models_json_schema

PRIVATE = {"BaseModel", "Strict"}

models = [m for n, m in vars(schemas).items() if isinstance(m, type) and issubclass(m, BaseModel) and n not in PRIVATE]
_, schema = models_json_schema([(m, "serialization") for m in models], ref_template="#/$defs/{model}")
schema["$schema"] = "http://json-schema.org/draft-07/schema#"
schema["title"] = "Engine contracts"
json.dump(schema, sys.stdout, indent=1, sort_keys=True)
