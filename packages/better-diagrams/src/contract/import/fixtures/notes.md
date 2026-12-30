# The bakery

Some words, and a block that is code:

```js
const table = "none";
```

## How an order goes

- in a list

  ```mermaid
  flowchart LR
    a[Order] --> b{Free?}
    b -->|yes| c[Bake]
    b ~~~ d
    nonsense here )(
  ```

```mermaid
pie title Sales
  "Bread" : 3
```

## Who talks to whom

~~~plantuml
@startuml
actor Ada
participant "Web app" as W
database Store as S
Ada -> W : order
activate W
W -> S ++ : save
S --> W -- : saved
note right of W: Remembered
alt paid
  W ->> Ada : receipt
else not
  W --> Ada : bill
end
W ->] : gone
deactivate W
@enduml
~~~

### The tables

```sql
CREATE TABLE cakes (id int primary key, name text not null);
```

```prisma
model Cake {
  id Int @id
}
```
