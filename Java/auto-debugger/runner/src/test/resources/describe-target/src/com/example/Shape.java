package com.example;

public interface Shape {
    double area();

    default String describe() {
        return "shape";
    }
}
