"""Validated domain inputs; visual layout is not genealogical data."""
from datetime import date
from typing import Annotated, Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field, model_validator

class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

class DateValue(StrictModel):
    precision: Literal["exact", "month", "year", "range", "about", "before", "after", "unknown"]
    original_text: str = Field(default="", max_length=300)
    start: str | None = Field(default=None, max_length=10)
    end: str | None = Field(default=None, max_length=10)

    @model_validator(mode="after")
    def validate_dates(self):
        # Normalized boundaries, when supplied, are ISO dates; original wording stays intact.
        try:
            for value in (self.start, self.end):
                if value is not None and date.fromisoformat(value).isoformat() != value:
                    raise ValueError("Use YYYY-MM-DD for boundaries")
        except ValueError as exc:
            raise ValueError("Invalid date boundary") from exc
        if self.start and self.end and self.start > self.end:
            raise ValueError("Date range is reversed")
        if self.precision == "exact" and (not self.start or self.end not in (None, self.start)):
            raise ValueError("Exact date requires start")
        if self.precision == "range" and (not self.start or not self.end):
            raise ValueError("Range requires both boundaries")
        if self.precision == "unknown" and (self.start or self.end):
            raise ValueError("Unknown date has no boundaries")
        if self.precision not in ("unknown", "exact", "range") and not self.original_text.strip() and not (self.start or self.end):
            raise ValueError("Provide an original partial date or a calendar anchor")
        return self

class CustomField(StrictModel):
    label: str = Field(min_length=1, max_length=200)
    kind: Literal["text", "key_value", "text_with_title"] = "text"
    value: str = Field(default="", max_length=20000)

class NamePeriod(StrictModel):
    given_names: str = Field(default="",max_length=300)
    patronymic: str = Field(default="",max_length=300)
    family_name: str = Field(default="",max_length=300)
    reason: Literal["birth","marriage","legal","preferred","other"] = "other"
    start: DateValue | None = None
    end: DateValue | None = None

    @model_validator(mode="after")
    def validate_period(self):
        if not any(v.strip() for v in (self.given_names,self.patronymic,self.family_name)):
            raise ValueError("Name period requires a name")
        if self.start and self.end and self.start.precision==self.end.precision=="exact" and self.start.start>self.end.start:
            raise ValueError("Name period ends before it begins")
        return self

class PersonInput(StrictModel):
    display_label: str = Field(default="",max_length=300)
    given_names: str = Field(default="", max_length=300)
    family_name: str = Field(default="", max_length=300)
    patronymic: str = Field(default="",max_length=300)
    birth_family_name: str = Field(default="",max_length=300)
    name_history: list[NamePeriod] = Field(default_factory=list,max_length=100)
    life_status: Literal["alive","deceased","unknown"] = "unknown"
    aliases: list[Annotated[str, Field(max_length=300)]] = Field(default_factory=list, max_length=100)
    birth: DateValue | None = None
    death: DateValue | None = None
    notes: str = Field(default="", max_length=100000)
    fields: list[CustomField] = Field(default_factory=list, max_length=200)

    @model_validator(mode="after")
    def life_state(self):
        if self.life_status=="alive" and self.death is not None and self.death.precision!="unknown":
            raise ValueError("A living person cannot have a recorded death date")
        return self

class RelationshipInput(StrictModel):
    from_id: UUID
    to_id: UUID
    kind: Literal["parent", "partner"]
    subtype: Literal["biological", "adoptive", "unspecified", "married", "partner"] = "unspecified"
    note: str = Field(default="", max_length=20000)

    @model_validator(mode="after")
    def validate_kind(self):
        if self.from_id == self.to_id:
            raise ValueError("A person cannot be related to themselves")
        if self.kind == "parent" and self.subtype not in ("biological", "adoptive", "unspecified"):
            raise ValueError("Invalid parent subtype")
        if self.kind == "partner" and self.subtype not in ("married", "partner", "unspecified"):
            raise ValueError("Invalid partner subtype")
        return self

class Position(StrictModel):
    id: UUID
    x: float = Field(ge=-10000000, le=10000000)
    y: float = Field(ge=-10000000, le=10000000)

class CommandBase(StrictModel):
    command_id: UUID
    expected_revision: int = Field(ge=0)

class AddPerson(CommandBase):
    op: Literal["add_person"]
    id: UUID
    person: PersonInput
    position: Position | None = None

    @model_validator(mode="after")
    def same_id(self):
        if self.position and self.position.id != self.id:
            raise ValueError("Position belongs to another person")
        return self

class AddConnectedPerson(AddPerson):
    op: Literal["add_connected_person"]
    relationship_id: UUID
    relationship: RelationshipInput

    @model_validator(mode="after")
    def connected(self):
        if self.relationship_id == self.id or self.id not in (self.relationship.from_id,self.relationship.to_id):
            raise ValueError("Relation must reference the new person")
        return self

class FaceRegion(StrictModel):
    id: UUID
    person_id: UUID
    x: float = Field(ge=0,le=1)
    y: float = Field(ge=0,le=1)
    width: float = Field(gt=0,le=1)
    height: float = Field(gt=0,le=1)

    @model_validator(mode="after")
    def inside_image(self):
        if self.x+self.width>1.00000001 or self.y+self.height>1.00000001:
            raise ValueError("Region must be within the image")
        return self

class AddPersonFromRecord(AddPerson):
    op: Literal["add_person_from_record"]
    record_id: UUID
    face: FaceRegion | None = None

    @model_validator(mode="after")
    def linked_face(self):
        if self.face and self.face.person_id!=self.id:
            raise ValueError("Face must refer to the new person")
        return self

class UpdatePerson(CommandBase):
    op: Literal["update_person"]
    id: UUID
    person: PersonInput

class SetPersonAvatarColor(CommandBase):
    op: Literal["set_person_avatar_color"]
    id: UUID
    color: Literal["green", "blue", "purple", "orange", "gray"] | None

class MergePerson(CommandBase):
    op: Literal["merge_person"]
    id: UUID
    source_id: UUID
    person: PersonInput

    @model_validator(mode="after")
    def distinct(self):
        if self.id==self.source_id:
            raise ValueError("Select two different people")
        return self

class RemovePerson(CommandBase):
    op: Literal["delete_person", "restore_person"]
    id: UUID

class AddRelationship(CommandBase):
    op: Literal["add_relationship","update_relationship"]
    id: UUID
    relationship: RelationshipInput

class ParentSelection(StrictModel):
    id: UUID
    parent_id: UUID
    subtype: Literal["biological","adoptive","unspecified"] = "unspecified"

class AddUnionChild(CommandBase):
    op: Literal["add_union_child"]
    union_id: UUID
    child_id: UUID
    parents: list[ParentSelection] = Field(min_length=1,max_length=2)

    @model_validator(mode="after")
    def distinct_parents(self):
        if len({p.id for p in self.parents})!=len(self.parents) or len({p.parent_id for p in self.parents})!=len(self.parents):
            raise ValueError("Duplicate parent or relationship ID")
        if any(p.parent_id==self.child_id for p in self.parents):
            raise ValueError("Child cannot be a parent of themselves")
        return self

class RemoveRelationship(CommandBase):
    op: Literal["delete_relationship"]
    id: UUID

class MovePeople(CommandBase):
    op: Literal["move_people"]
    positions: list[Position] = Field(min_length=1, max_length=1000)

class MoveGraph(CommandBase):
    op: Literal["move_graph"]
    people: list[Position] = Field(default_factory=list,max_length=1000)
    records: list[Position] = Field(default_factory=list,max_length=1000)

    @model_validator(mode="after")
    def valid_batch(self):
        if not 1<=len(self.people)+len(self.records)<=1000 or len({p.id for p in self.people})!=len(self.people) or len({p.id for p in self.records})!=len(self.records):
            raise ValueError("Invalid or duplicate mixed graph positions")
        return self

class UndoRedo(CommandBase):
    op: Literal["undo", "redo"]

class RecordLink(StrictModel):
    target_id: UUID
    kind: Literal["related","source","place"] = "related"
    note: str = Field(default="",max_length=2000)

class FieldDefinition(StrictModel):
    id: UUID
    name: str = Field(min_length=1,max_length=200)
    kind: Literal["text","long_text","number","boolean","date"] = "text"

    @model_validator(mode="after")
    def nonblank(self):
        if not self.name.strip():
            raise ValueError("Field name required")
        return self

class TypeBase(StrictModel):
    name: str = Field(min_length=1,max_length=200)
    retired: bool = False

    @model_validator(mode="after")
    def nonblank(self):
        if not self.name.strip():
            raise ValueError("Type name required")
        return self

class NodeType(TypeBase):
    category: Literal["node"]
    fields: list[FieldDefinition] = Field(default_factory=list,max_length=100)

    @model_validator(mode="after")
    def unique_fields(self):
        if len({f.id for f in self.fields})!=len(self.fields) or len({f.name.strip().casefold() for f in self.fields})!=len(self.fields):
            raise ValueError("Duplicate field ID or name")
        return self

EndpointKind=Literal["person","record"]

class LinkType(TypeBase):
    category: Literal["link"]
    symmetric: bool = False
    from_kinds: list[EndpointKind] = Field(default_factory=lambda:["person","record"],min_length=1,max_length=2)
    to_kinds: list[EndpointKind] = Field(default_factory=lambda:["person","record"],min_length=1,max_length=2)

    @model_validator(mode="after")
    def endpoint_rules(self):
        if len(set(self.from_kinds))!=len(self.from_kinds) or len(set(self.to_kinds))!=len(self.to_kinds):
            raise ValueError("Duplicate endpoint kind")
        if self.symmetric and set(self.from_kinds)!=set(self.to_kinds):
            raise ValueError("Symmetric links must allow the same endpoint categories")
        return self

TypeDefinition=Annotated[NodeType|LinkType,Field(discriminator="category")]

class SaveType(CommandBase):
    op: Literal["add_type","update_type"]
    id: UUID
    definition: TypeDefinition

class DeleteType(CommandBase):
    op: Literal["delete_type"]
    id: UUID

class LinkDetails(StrictModel):
    start: DateValue | None = None
    end: DateValue | None = None
    role: str = Field(default="",max_length=300)
    status: Literal["recorded","unverified","supported","disputed"] = "recorded"
    fields: list[CustomField] = Field(default_factory=list,max_length=100)
    source_ids: list[UUID] = Field(default_factory=list,max_length=100)

    @model_validator(mode="after")
    def check(self):
        if self.start and self.end and self.start.precision==self.end.precision=="exact" and self.start.start>self.end.start:
            raise ValueError("Link period ends before it begins")
        if len(set(self.source_ids))!=len(self.source_ids):
            raise ValueError("Duplicate source references")
        return self

class CustomLink(StrictModel):
    type_id: UUID
    from_kind: EndpointKind
    from_id: UUID
    to_kind: EndpointKind
    to_id: UUID
    note: str = Field(default="",max_length=20000)
    details: LinkDetails = Field(default_factory=LinkDetails)

    @model_validator(mode="after")
    def not_self(self):
        if (self.from_kind,self.from_id)==(self.to_kind,self.to_id):
            raise ValueError("Self link is not allowed")
        return self

class SaveCustomLink(CommandBase):
    op: Literal["add_custom_link","update_custom_link"]
    id: UUID
    link: CustomLink
    new_type: LinkType | None = None

    @model_validator(mode="after")
    def validate_new(self):
        if self.new_type and (self.op!="add_custom_link" or self.new_type.retired):
            raise ValueError("Only an active new type can accompany a new link")
        return self

class DeleteCustomLink(CommandBase):
    op: Literal["delete_custom_link"]
    id: UUID

class Coordinates(StrictModel):
    x: float = Field(ge=-10000000,le=10000000)
    y: float = Field(ge=-10000000,le=10000000)

class GeoPoint(StrictModel):
    latitude: float = Field(ge=-90,le=90,allow_inf_nan=False)
    longitude: float = Field(ge=-180,le=180,allow_inf_nan=False)
    precision: Literal["approximate","recorded"] = "approximate"
    source: str = Field(default="",max_length=2000)

class RecordInput(StrictModel):
    kind: Literal["photo", "document", "audio", "video", "event", "story", "place", "source", "claim", "custom"]
    position: Coordinates | None = None
    geo: GeoPoint | None = None
    transcript: str = Field(default="",max_length=100000)
    custom_type_id: UUID | None = None
    custom_values: dict[UUID,str|float|bool|DateValue|None] = Field(default_factory=dict,max_length=100)
    title: str = Field(min_length=1,max_length=300)
    description: str = Field(default="",max_length=100000)
    date: DateValue | None = None
    people: list[UUID] = Field(default_factory=list,max_length=500)
    asset_hash: str | None = Field(default=None,pattern="^[a-f0-9]{64}$")
    original_name: str = Field(default="",max_length=255)
    links: list[RecordLink] = Field(default_factory=list,max_length=500)
    faces: list[FaceRegion] = Field(default_factory=list,max_length=200)
    claim_key: str = Field(default="",max_length=200)
    claim_status: Literal["unverified","supported","disputed","rejected"] = "unverified"

    @model_validator(mode="after")
    def validate_record(self):
        if self.transcript and self.kind not in ('audio','video'):
            raise ValueError('Transcript requires audio/video')
        if self.geo is not None and self.kind!='place':
            raise ValueError('Geographic coordinates require a place record')
        if (self.kind=="custom")!=(self.custom_type_id is not None) or (self.kind!="custom" and self.custom_values):
            raise ValueError("Custom records require a schema; standard records cannot contain custom schema fields")
        if not self.title.strip():
            raise ValueError("Title is required")
        if len(set(self.people)) != len(self.people):
            raise ValueError("Duplicate person reference")
        if len({(link.target_id,link.kind) for link in self.links}) != len(self.links):
            raise ValueError("Duplicate record link")
        if self.faces and self.kind!="photo":
            raise ValueError("Face regions require a photo")
        if len({f.id for f in self.faces})!=len(self.faces) or any(f.person_id not in self.people for f in self.faces):
            raise ValueError("Invalid or unlinked face region")
        if self.kind == "claim" and (not self.claim_key.strip() or not self.people):
            raise ValueError("A claim requires a subject and property")
        if self.kind in ("photo","document","audio","video") and not self.asset_hash:
            raise ValueError("File is required")
        if self.kind not in ("photo","document","audio","video") and self.asset_hash:
            raise ValueError("Unexpected file")
        return self

class SaveRecord(CommandBase):
    op: Literal["add_record","update_record"]
    id: UUID
    record: RecordInput

class RemoveRecord(CommandBase):
    op: Literal["delete_record","restore_record"]
    id: UUID

class BatchPhoto(StrictModel):
    id: UUID
    asset_hash: str = Field(pattern="^[a-f0-9]{64}$")
    original_name: str = Field(min_length=1,max_length=255)
    title: str = Field(min_length=1,max_length=300)

class ImportPhotos(CommandBase):
    op: Literal["import_photos"]
    photos: list[BatchPhoto] = Field(min_length=1,max_length=200)
    person_id: UUID | None = None
    skip_duplicates: bool = True

    @model_validator(mode="after")
    def unique_ids(self):
        if len({p.id for p in self.photos})!=len(self.photos):
            raise ValueError("Duplicate photo ID")
        return self

class LayoutInput(StrictModel):
    name: str = Field(min_length=1,max_length=200)
    positions: list[Position] = Field(default_factory=list,max_length=10000)
    record_positions: list[Position] = Field(default_factory=list,max_length=20000)
    focus_id: UUID | None = None

    @model_validator(mode="after")
    def validate_layout(self):
        if not self.name.strip():
            raise ValueError("Layout name required")
        if len({p.id for p in self.positions})!=len(self.positions) or len({p.id for p in self.record_positions})!=len(self.record_positions):
            raise ValueError("Duplicate layout position")
        return self

class SaveLayout(CommandBase):
    op: Literal["add_layout","update_layout"]
    id: UUID
    layout: LayoutInput

class DeleteLayout(CommandBase):
    op: Literal["delete_layout"]
    id: UUID

# Saved views are archive data, independent from graph positions and facts.
class LensSettings(StrictModel):
    categories: list[Annotated[str,Field(max_length=100)]] = Field(default_factory=list,max_length=600)
    relations: list[Annotated[str,Field(max_length=100)]] = Field(default_factory=list,max_length=600)
    query: str = Field(default="",max_length=1000)
    year: int | None = Field(default=None,ge=1,le=9999)
    unknown: bool = True

class SavedLensInput(StrictModel):
    kind: Literal["lens"]
    name: str = Field(min_length=1,max_length=80)
    center: str = Field(pattern=r"^[pr]:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
    depth: int = Field(ge=1,le=4)
    lens: LensSettings

class SavedCollectionInput(StrictModel):
    kind: Literal["collection"]
    name: str = Field(min_length=1,max_length=80)
    query: str = Field(default="",max_length=1000)
    category: str = Field(default="all",max_length=100)
    after: int | None = Field(default=None,ge=1,le=9999)
    before: int | None = Field(default=None,ge=1,le=9999)

    @model_validator(mode="after")
    def period(self):
        if self.after is not None and self.before is not None and self.after>self.before:
            raise ValueError("Collection period reversed")
        return self

class SavedGroupInput(StrictModel):
    kind: Literal["group"]
    name: str = Field(min_length=1,max_length=80)
    color: Literal["green","blue","purple","orange","gray"] = "green"
    members: list[Annotated[str,Field(pattern=r"^[pr]:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")]] = Field(min_length=1,max_length=500)

    @model_validator(mode="after")
    def unique_members(self):
        if len(set(self.members))!=len(self.members):
            raise ValueError("Duplicate group member")
        return self

SavedViewInput = Annotated[SavedLensInput | SavedCollectionInput | SavedGroupInput,Field(discriminator="kind")]

class SaveView(CommandBase):
    op: Literal["add_view","update_view"]
    id: UUID
    view: SavedViewInput

class DeleteView(CommandBase):
    op: Literal["delete_view"]
    id: UUID

Command = Annotated[
    AddPerson | AddConnectedPerson | AddPersonFromRecord | UpdatePerson | SetPersonAvatarColor | MergePerson | RemovePerson | AddRelationship | AddUnionChild | RemoveRelationship | MovePeople | MoveGraph | UndoRedo | SaveRecord | RemoveRecord | ImportPhotos | SaveLayout | DeleteLayout | SaveType | DeleteType | SaveCustomLink | DeleteCustomLink | SaveView | DeleteView,
    Field(discriminator="op"),
]

class ProjectInput(StrictModel):
    name: str = Field(min_length=1, max_length=200)
