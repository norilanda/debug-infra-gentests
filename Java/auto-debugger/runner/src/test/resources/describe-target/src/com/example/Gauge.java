package com.example;

import com.other.Limits;

public class Gauge implements Limits {
    private int reading;

    public int read() {
        return reading;
    }

    public static int max() {
        return LIMIT;
    }
}
