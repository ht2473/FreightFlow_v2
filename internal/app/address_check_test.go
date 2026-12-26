package app

import (
	"bytes"
	"testing"

	"github.com/xuri/excelize/v2"

	"freightflow/internal/search"
)

func TestReadAddresses(t *testing.T) {
	f := excelize.NewFile()
	defer f.Close()
	put := func(cell, value string) {
		if err := f.SetCellStr("Sheet1", cell, value); err != nil {
			t.Fatal(err)
		}
	}
	open := func() *bytes.Buffer {
		b, err := f.WriteToBuffer()
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	put("B1", "Адрес")
	put("B2", "  Москва, ул. Тверская, д. 5 ")
	put("B4", "ул.Тверская, д.5")
	rows, err := readAddresses(open(), "B", true)
	if err != nil || len(rows) != 3 || rows[0].Row != 2 || rows[1].Input != "" || rows[2].Row != 4 {
		t.Fatal(rows, err)
	}
	for _, row := range []checkedAddress{rows[0], rows[2]} {
		if key := search.AddressKey(row.Input); key != "тверская улица дом 5" {
			t.Fatal(key)
		}
	}
	if _, err := readAddresses(open(), "C", true); err == nil {
		t.Fatal("empty column")
	}
	put("B102", "Москва")
	if _, err := readAddresses(open(), "B", true); err == nil {
		t.Fatal("too many rows")
	}
	if _, err := readAddresses(bytes.NewBufferString("invalid"), "B", true); err == nil {
		t.Fatal("invalid file")
	}
}
