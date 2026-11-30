# Inheritance and Polymorphism

Inheritance lets a derived class reuse and extend a base class.

```cpp
class Dog : public Animal {
};
```

Polymorphism includes:
- Compile-time polymorphism such as function/operator overloading
- Runtime polymorphism through virtual functions

Use `override` when a derived method intentionally overrides a virtual base method.
